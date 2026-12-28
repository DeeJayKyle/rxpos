// The AI routes that read invoices and prescriptions and answer questions, and health news (split out of worker/index.ts, 2026-12; code unchanged)
import { json, roleCan, anyPerm, takeHourly, cors } from './index.ts';
import { geminiRoutes } from './gemini.ts';
import { textLayer, claudeOn, claudeRead, CLAUDE_MODEL, withTextLayer } from './claude-reader.ts';
import { firstJson, runAi, aiRoutes, idleRoutes } from './ai-routes.ts';
import { INVOICE_PROMPT } from './invoiceprompt.ts';
import { clean as cleanInvoice, finish as finishInvoice } from './invoiceread.ts';
import { safeRename } from '../src/medname.ts';


// ---------- AI (Cloudflare Workers AI, open models): prescription reading & drug quizzes ----------
// Mistral Small 3.1 (open source, Apache-2.0): reads images (typed & handwritten text) and writes well
const VISION = '@cf/mistralai/mistral-small-3.1-24b-instruct';

const TEXT = VISION;

// invoices: two different open models read each page independently and are cross-checked (see /api/ai/invoice)
const INVOICE_MODELS = [VISION, '@cf/meta/llama-4-scout-17b-16e-instruct'];

export async function ai(env: any, path: string, body: any, who: any) {
  const lic = JSON.parse(who.tenantRow.features || '{}');
  if (lic.ai === false) return json({ error: 'AI features are switched off for this pharmacy.' }, 403);
  // Gemini (worker/gemini.ts): its own daily allowance, and it needs no Workers AI, so a pharmacy's hub can have it too
  const g = await geminiRoutes(env, path, body, who.tenant, async (perm: any) => who.viaKey || roleCan(env, who.tenant, who.role, perm), json);
  if (g) return g;
  if (!env.AI) return json({ error: 'AI is not set up on this cloud.' }, 503);
  // 2026-11 audit: AI costs the cloud's allowance on every call (an invoice page runs two models), and any signed-in
  // pass could call it without limit: now an hourly allowance per pharmacy, and the permission of the screen using it
  const need = { '/api/ai/prescription': ['pos.sell', 'prescriptions'], '/api/ai/invoice': ['stock.receive', 'purchases.edit'], '/api/ai/names': ['medicines.manage'] }[path];
  if (need && !(await anyPerm(env, who, need))) return json({ error: need.includes('stock.receive') ? 'Only staff who receive stock can read invoices.' : 'Only staff who sell or dispense can read prescriptions.' }, 403);
  const quota = Number(env.AI_PER_HOUR) || 400;
  if (!(await takeHourly(env, '__ai__:' + who.tenant, quota))) return json({ error: 'The AI has been used a lot in the last hour at this pharmacy. Try again a little later.' }, 429);
  if (path === '/api/ai/prescription') {
    const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(String(body.image || ''));
    if (!m || m[2].length > 2_000_000) return json({ error: 'Send a JPG or PNG photo under 1.5 MB.' }, 400);
    const prompt = 'You are helping a pharmacist in Uganda read a medical prescription (typed or handwritten). Read every medicine on it. ' +
      'Reply with ONLY this JSON, no other text: {"patient":"","prescriber":"","facility":"","date":"","diagnosis":"","medicines":[{"name":"","strength":"","form":"","dose":"","frequency":"","duration":"","quantity":"","unclear":false}],"notes":""}. ' +
      'Use generic or brand names exactly as written; expand common abbreviations (tds = three times a day, bd = twice a day, od = once a day, prn = when needed, stat = immediately). Set "unclear": true for anything hard to read. Leave unknown fields empty.';
    // Claude reads handwriting best (worker/claude-reader.ts); the open model when it isn't set up or can't answer
    const text = textLayer(body.text);
    let parsed = null, model = VISION;
    if (claudeOn(env, lic)) {
      try { parsed = firstJson(await claudeRead(env, { prompt, image: body.image, text, maxTokens: 4000 })); model = CLAUDE_MODEL; }
      catch { parsed = null; }
    }
    if (!parsed) {
      const out = await runAi(env, VISION, { messages: [{ role: 'user', content: [{ type: 'text', text: withTextLayer(prompt, text) }, { type: 'image_url', image_url: { url: body.image } }] }], max_tokens: 900, temperature: 0.1 });
      // 1 Dec 2026 audit: an answer with no JSON in it is a clear "try again" (502), not a crash (500)
      try { parsed = firstJson(out.response); } catch { return json({ error: 'The AI answer could not be read. Try again.' }, 502); }
    }
    parsed.medicines = (Array.isArray(parsed.medicines) ? parsed.medicines : []).filter((x: any) => x && x.name).slice(0, 15);
    return json({ ...parsed, model });
  }
  if (path === '/api/ai/invoice') {
    // one page of a supplier's invoice / delivery note (PDF pages are turned into images on the device). Two models
    // read it independently; the lines are cross-checked (worker/invoiceread.ts): where the readings agree the line is
    // confident, where they disagree, don't add up or only one saw a line, it is flagged for the person to check.
    const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(String(body.image || ''));
    if (!m || m[2].length > 2_800_000) return json({ error: 'Send a JPG or PNG image under 2 MB.' }, 400);
    // With Claude set up (worker/claude-reader.ts) it is the first reading and Mistral the second; else the two open
    // models. A digital PDF's own text layer (sent by the device) goes to both readers with the image.
    const text = textLayer(body.text), prompt = withTextLayer(INVOICE_PROMPT, text);
    const models = claudeOn(env, lic) ? [CLAUDE_MODEL, VISION] : INVOICE_MODELS;
    const readWith = async (model: string) => {
      if (model === CLAUDE_MODEL) return cleanInvoice(firstJson(await claudeRead(env, { prompt: INVOICE_PROMPT, image: body.image, text, maxTokens: 12000 })));
      const out = await runAi(env, model, { messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: body.image } }] }], max_tokens: 3000, temperature: 0.1 });
      return cleanInvoice(firstJson(out.response ?? out));
    };
    const [a, b] = await Promise.allSettled([readWith(models[0]), readWith(models[1])]);
    const first = a.status === 'fulfilled' ? a.value : b.status === 'fulfilled' ? b.value : null;
    if (!first) throw new Error('The invoice could not be read. Try again in a moment.');
    const second = a.status === 'fulfilled' && b.status === 'fulfilled' ? b.value : null;
    const r = finishInvoice(first, second);
    return json({ ...r, models: models.filter((x, i) => [a, b][i].status === 'fulfilled') });
  }
  if (path === '/api/ai/names') {
    // consistent medicine names (the owner's request, 2026-11-20): SUGGESTIONS only, never saved here; the app shows
    // each one for a person to tick and approve (components/NameCheck.jsx). A suggestion that changes a number
    // (strength, pack) or turns the name into another medicine is dropped (src/medname.ts safeRename).
    const items = (Array.isArray(body.items) ? body.items : []).filter((x: any) => x && x.id && x.name).slice(0, 60)
      .map((x: any) => ({ id: String(x.id).slice(0, 60), name: String(x.name).slice(0, 120), generic: String(x.generic || '').slice(0, 120), form: String(x.form || '').slice(0, 40) }));
    if (!items.length) return json({ suggestions: [] });
    const prompt = 'You tidy the medicine list of a pharmacy in Uganda so every name follows one consistent style: "Brand or generic name, strength, form, pack", ' +
      'e.g. "Paracetamol 500mg Tablets", "Amoxil 250mg/5ml Suspension 100ml", "Coartem 80/480 Tablets 6x30". Rules: Title Case words (keep short codes like DS, SR, ORS, AL in capitals); ' +
      'strengths joined and lower case (500mg, 5ml, 1g); form words written out (Tablets, Capsules, Syrup, Suspension, Injection, Cream, Ointment); fix obvious spelling mistakes of well-known medicines. ' +
      'NEVER change, add or remove a number, a strength or the medicine itself; never merge two items. If a name is already fine, leave it out. ' +
      'Reply with ONLY a JSON array, no other text: [{"id":"","name":"the suggested name","why":"a few words"}].\n' + JSON.stringify(items);
    const out = await runAi(env, TEXT, { messages: [{ role: 'user', content: prompt }], max_tokens: 2500, temperature: 0.1 });
    const byId = new Map<any, any>(items.map((x: any) => [x.id, x]));
    let list;
    try { list = firstJson(out.response ?? out, '['); } catch { list = []; }
    const suggestions = (Array.isArray(list) ? list : []).map((x) => ({ id: String(x?.id || ''), name: String(x?.name || '').replace(/\s+/g, ' ').trim().slice(0, 120), why: String(x?.why || '').slice(0, 120) }))
      .filter((x: any) => byId.has(x.id) && safeRename(byId.get(x.id).name, x.name));
    return json({ suggestions, model: TEXT });
  }
  if (path === '/api/ai/quiz') {
    const drugs = (Array.isArray(body.drugs) ? body.drugs : []).map((d: any) => String(d).slice(0, 60)).filter(Boolean).slice(0, 10);
    if (drugs.length < 2) return json({ error: 'Need at least two medicines.' }, 400);
    const n = Math.min(10, Math.max(3, Number(body.count) || 8));
    const prompt = `Write ${n} multiple-choice questions to train pharmacy staff in Uganda about these medicines: ${drugs.join(', ')}. ` +
      'Cover what each is used for, important side effects, key counselling points, and common interactions or cautions. Use accurate, standard pharmacology (WHO / BNF level). ' +
      'Reply with ONLY a JSON array, no other text: [{"q":"question","options":["A","B","C","D"],"answer":0,"explain":"one short sentence why"}]. "answer" is the index (0-3) of the correct option. Each question has exactly 4 options and only one correct answer.';
    const out = await runAi(env, TEXT, { messages: [{ role: 'system', content: 'You are a careful clinical pharmacist and educator.' }, { role: 'user', content: prompt }], max_tokens: 2200, temperature: 0.4 });
    let qs; try { qs = firstJson(out.response, '['); } catch { qs = []; } // no JSON in the answer: the 502 below
    qs = qs.filter((x: any) => x && x.q && Array.isArray(x.options) && x.options.length === 4 && x.answer >= 0 && x.answer < 4).slice(0, n);
    if (!qs.length) return json({ error: 'The AI did not produce a usable quiz. Try again.' }, 502);
    return json({ questions: qs, model: TEXT });
  }
  // the copilot (till commands, owner questions, device diagnosis) and vision (invoice / prescription) routes
  const r = await aiRoutes(env, path, body, (perm: any) => (who.viaKey ? true : roleCan(env, who.tenant, who.role, perm)), json, { claude: claudeOn(env, lic) });
  if (r) return r;
  // the idle screen's AI cards and pictures (any signed-in person: the screen shows on every till)
  const idle = await idleRoutes(env, path, body, json);
  if (idle) return idle;
  return json({ error: 'Not found' }, 404);
}


// ---------- health alerts (WHO Disease Outbreak News) ----------
const NEAR = /uganda|kenya|tanzania|rwanda|burundi|south sudan|congo|ethiopia|somalia|africa/i;

export async function healthAlerts() {
  const cache = typeof caches !== 'undefined' ? caches.default : null; // Cloudflare's cache (absent on a hub)
  const key = new Request('https://rxpos.cache/health-alerts-v1');
  const hit = cache && (await cache.match(key).catch(() => null));
  if (hit) return hit;
  let r;
  try { r = await fetch('https://www.who.int/api/news/diseaseoutbreaknews?sf_culture=en&$orderby=PublicationDateAndTime%20desc&$top=12&$select=Title,PublicationDateAndTime,UrlName', { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) }); } catch { r = null; }
  if (!r?.ok) return json({ error: 'WHO alerts are unavailable right now', items: [] }, 502);
  const items = ((await r.json()).value || []).map((x: any) => ({ title: x.Title, date: String(x.PublicationDateAndTime).slice(0, 10), url: 'https://www.who.int/emergencies/disease-outbreak-news/item/' + x.UrlName, near: NEAR.test(x.Title) }));
  const res = new Response(JSON.stringify({ source: 'World Health Organization – Disease Outbreak News', items }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=10800', ...cors } });
  if (cache) await cache.put(key, res.clone()).catch(() => {});
  return res;
}
