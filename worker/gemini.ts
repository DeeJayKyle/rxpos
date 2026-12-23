// Google Gemini behind the cloud (23 Dec 2026): invoice and prescription photos, the Ctrl+K assistant and medicine
// information. Mounted by worker/index.ts under /api/ai/ after the sign-in, so every route needs a pharmacy's pass.
//
//   POST /api/ai/scan       { kind: 'invoice', image, text? }       → { kind, lines: [{ name, batch, expiry, boxes, unitsPerBox, unitCostUGX, confidence, match }] }
//                           { kind: 'prescription', image }         → { kind, prescriber, items: [{ name, qty, unit, directions, confidence, match }] }
//   POST /api/ai/omnibar    { text }                                → { action: 'ADD_ITEMS' | 'NAVIGATE' | 'SEARCH' | 'NONE', … }
//   POST /api/ai/drug-info  { mode: 'info' | 'interactions', drugs } → { ingredients, equivalents, interactions, summary, cached, sources }
//
// The key is the Worker secret GEMINI_API_KEY (on a pharmacy's hub: RXPOS_GEMINI_API_KEY). It never leaves the cloud:
// devices only ever talk to these routes. Without the key every route answers 503 and the apps use what they had before.
//
// Whatever the model writes, only checked fields of the right type reach a device, and nothing here saves to a
// pharmacy's records: a person reviews every line first (the owner's law, worker/ownerlaw.ts).
//
// A day's fair use per pharmacy (ai_usage_daily, Uganda days): 40 photos and 150 text questions. A question answered
// from the shared medicine cache (ai_drug_cache) costs nothing. That cache holds medicine facts only: its key is the
// medicine names, folded to plain letters, and the model is asked with that same folded text, so no pharmacy can put
// its own wording (or a person's name) into an answer another pharmacy reads.
import CATALOG from '../src/data/catalog.json' with { type: 'json' };
import { fold } from '../src/fold.ts';
import { cleanCommand, cleanInvoiceLines, cleanPrescription, firstJson, NAV_ROUTES } from './ai-routes.ts';
import { textLayer, withTextLayer } from './claude-reader.ts';
import { eatDay } from './summary.ts';

export const GEMINI_DDL: Record<string, string> = {
  ai_drug_cache: 'CREATE TABLE ai_drug_cache (k TEXT PRIMARY KEY, v TEXT NOT NULL, model TEXT, at INTEGER NOT NULL)',
  ai_usage_daily: 'CREATE TABLE ai_usage_daily (tenant TEXT NOT NULL, day TEXT NOT NULL, vision INTEGER NOT NULL DEFAULT 0, texts INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (tenant, day))',
};
export const DAILY_CAPS: Record<string, number> = { vision: 40, texts: 150 };
export const CACHE_DAYS = 180; // an answer older than this is asked again

/** The models, each replaceable with a Worker variable when Google retires one */
export const modelsOf = (env: any) => ({
  scan: env.GEMINI_SCAN_MODEL || 'gemini-3.8-flash',
  omnibar: env.GEMINI_OMNIBAR_MODEL || 'gemini-3.5-flash-lite',
  drugInfo: env.GEMINI_DRUG_MODEL || 'gemini-2.5-flash-lite',
});
export const geminiOn = (env: any) => !!env.GEMINI_API_KEY;
export const GEMINI_PATHS = new Set(['/api/ai/scan', '/api/ai/omnibar', '/api/ai/drug-info']);

// ---------- the day's allowance ----------
/** Take one from the day's allowance in one statement (so a burst can't pass the cap) → true when there was one left */
export async function takeDaily(db: any, tenant: string, kind: 'vision' | 'texts', day = eatDay().day) {
  const r = await db.prepare(`INSERT INTO ai_usage_daily (tenant, day, ${kind}) VALUES (?1, ?2, 1)
    ON CONFLICT(tenant, day) DO UPDATE SET ${kind} = ${kind} + 1 WHERE ${kind} < ?3 RETURNING ${kind} AS n`).bind(tenant, day, DAILY_CAPS[kind]).first();
  return !!r;
}
/** Give it back when Google never answered */
const giveBack = (db: any, tenant: string, kind: string, day: string) =>
  db.prepare(`UPDATE ai_usage_daily SET ${kind} = MAX(0, ${kind} - 1) WHERE tenant = ?1 AND day = ?2`).bind(tenant, day).run().catch(() => {});

// ---------- Google's API ----------
const BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';
const fail = (status: number, message: string) => Object.assign(new Error(message), { status, gemini: true });

/** One question to Gemini → { text, sources }. The key goes in a header, never in the address (addresses get logged). */
export async function askGemini(env: any, { model, prompt, image, schema, search = false, maxTokens = 4000, timeout = 30000 }: any) {
  const parts: any[] = [{ text: prompt }];
  if (image) { const m = IMAGE.exec(image)!; parts.push({ inlineData: { mimeType: 'image/' + m[1], data: m[2] } }); }
  let r: Response;
  try {
    r = await fetch(BASE + encodeURIComponent(model) + ':generateContent', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY }, signal: AbortSignal.timeout(timeout),
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        // Google Search and a response schema can't be used together on every model: a searched answer is asked for as JSON in words
        generationConfig: { maxOutputTokens: maxTokens, ...(schema && !search ? { responseMimeType: 'application/json', responseSchema: schema } : {}) },
        ...(search ? { tools: [{ googleSearch: {} }] } : {}),
      }),
    });
  } catch { throw fail(502, 'The AI could not be reached. Try again in a moment.'); }
  if (r.status === 429) throw fail(429, 'The AI is busy right now. Try again in a little while.');
  if (!r.ok) { console.warn('gemini refused', model, r.status); throw fail(502, 'The AI could not answer. Try again in a moment.'); } // never Google's own text: it can name the key's project
  const j: any = await r.json().catch(() => null);
  const c = j?.candidates?.[0];
  const text = (c?.content?.parts || []).filter((p: any) => !p.thought).map((p: any) => p.text || '').join('');
  if (!text) throw fail(502, 'The AI gave no answer. Try again.');
  const sources = (c?.groundingMetadata?.groundingChunks || []).map((x: any) => ({ title: String(x?.web?.title || '').slice(0, 120), url: String(x?.web?.uri || '') })).filter((x: any) => /^https:\/\//.test(x.url)).slice(0, 6);
  return { text, sources };
}

// ---------- the standard catalog ----------
let index: { id: string; name: string; key: string; words: Set<string> }[] | null = null;
const NAME = CATALOG.columns.indexOf('name'), GENERIC = CATALOG.columns.indexOf('generic');
const catalogIndex = () => (index ??= (CATALOG.rows as any[]).map((r, i) => {
  const name = String(r[NAME] ?? ''), key = fold(name + ' ' + (GENERIC >= 0 ? r[GENERIC] ?? '' : ''));
  return { id: 'cat-' + (i + 1), name, key, words: new Set(key.split(' ')) };
}));
const numbers = (s: string) => (s.match(/\d+(?:\.\d+)?/g) || []).join(' ');
const remembered = new Map<string, any>();
/**
 * The catalog medicine a written name most likely means: { id, name, score 0–1 } or null. A strength that was read
 * must agree: 250 mg is never offered for 500 mg.
 */
export function catalogMatch(written: string) {
  const q = fold(written);
  if (q.length < 3) return null;
  if (remembered.has(q)) return remembered.get(q);
  const words = q.split(' ').filter((w: string) => w.length > 1), first = words.find((w: string) => /[a-z]{3}/.test(w)) || '';
  const strength = (q.match(/\d+(?:\.\d+)?(?=(?:mg|mcg|g|ml|iu|%))/) || [])[0];
  let best: any = null, top = 0;
  if (first) for (const c of catalogIndex()) {
    if (!c.key.includes(first.slice(0, 4))) continue; // the medicine's own name has to be there
    let hit = 0;
    for (const w of words) hit += c.words.has(w) ? 1 : w.length > 3 && c.key.includes(w) ? 0.7 : 0;
    if (strength && !(' ' + numbers(c.key) + ' ').includes(' ' + strength + ' ')) continue;
    const s = hit / words.length - Math.abs(c.words.size - words.length) * 0.01;
    if (s > top) { top = s; best = c; }
  }
  const out = best && top >= 0.5 ? { id: best.id, name: best.name, score: Math.round(Math.min(1, top) * 100) / 100 } : null;
  if (remembered.size > 5000) remembered.clear();
  remembered.set(q, out);
  return out;
}

// ---------- prompts and the shape of each answer ----------
const IMAGE = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/;
const S = { type: 'STRING' }, N = { type: 'NUMBER' }, I = { type: 'INTEGER' };
const list = (properties: any, required: string[]) => ({ type: 'ARRAY', items: { type: 'OBJECT', properties, required } });
export const INVOICE_SCHEMA = { type: 'OBJECT', properties: { lines: list({ name: S, batch: S, expiry: S, boxes: I, unitsPerBox: I, unitCostUGX: N, confidence: N }, ['name', 'boxes', 'confidence']) }, required: ['lines'] };
export const RX_SCHEMA = { type: 'OBJECT', properties: { prescriber: S, items: list({ name: S, qty: I, unit: { type: 'STRING', enum: ['tablet', 'strip', 'box'] }, directions: S, confidence: N }, ['name', 'qty', 'unit', 'confidence']) }, required: ['items'] };
const COMMAND_SCHEMA = { type: 'OBJECT', properties: { action: { type: 'STRING', enum: ['ADD_ITEMS', 'NAVIGATE', 'SEARCH', 'NONE'] }, items: list({ name: S, qty: I, unit: { type: 'STRING', enum: ['tablet', 'strip', 'box'] } }, ['name', 'qty', 'unit']), to: S, query: S, reply: S }, required: ['action'] };
const DRUG_SCHEMA = { type: 'OBJECT', properties: { ingredients: { type: 'ARRAY', items: S }, equivalents: { type: 'ARRAY', items: S },
  interactions: list({ drugs: { type: 'ARRAY', items: S }, severity: { type: 'STRING', enum: ['major', 'moderate', 'minor'] }, effect: S, advice: S }, ['drugs', 'severity', 'effect']), summary: S }, required: ['summary'] };

const INVOICE_PROMPT = 'Read this supplier invoice or delivery note from a pharmacy wholesaler in Uganda. One entry in "lines" for every medicine line. "name": the medicine with its strength and form, as printed. ' +
  '"batch": as printed. "expiry": YYYY-MM-DD, or YYYY-MM when only a month is printed. "boxes": packs delivered. "unitsPerBox": units in one pack (10x10 = 100). "unitCostUGX": the price of ONE unit in Uganda shillings (pack price divided by unitsPerBox). ' +
  '"confidence": 0 to 1, how sure you are of the whole line; below 0.6 when anything on it is hard to read. Leave out what is not printed; never guess a batch or an expiry.';
const RX_PROMPT = 'Read the medicines on this prescription (typed or handwritten) for a pharmacist in Uganda. The picture was cropped to leave the patient out: do not report any patient name, phone or number even if you can see one. ' +
  '"name": the medicine with its strength. "qty" and "unit": what to dispense. "directions": how it is taken, in plain words. "prescriber": only the prescriber\'s name. "confidence": 0 to 1; below 0.6 for anything hard to read. Never guess a medicine.';
const COMMAND_PROMPT = 'You turn one short instruction from pharmacy staff in Uganda (English, Luganda or Swahili words may appear) into one JSON object. ADD_ITEMS: medicines to put on the sale, each with qty and unit (tablet, strip or box). ' +
  'NAVIGATE: open a page; "to" is one of ' + Object.entries(NAV_ROUTES).map(([k, v]) => `${k} (${v})`).join(', ') + '. SEARCH: they are looking for a medicine or a kind of medicine; "query" is a medicine or generic name to look up. NONE: anything else; "reply" says in one short sentence what you can do. Never invent a medicine that was not mentioned.\n\nInstruction: ';
const drugPrompt = (mode: string, names: string[]) => (mode === 'interactions'
  ? `For a pharmacist in Uganda: list the clinically relevant interactions between these medicines, each pair once, with severity (major, moderate or minor), the effect in one sentence and what to do. An empty list when there are none known. Medicines: ${names.join('; ')}.`
  : `For a pharmacist in Uganda: the active ingredients of this medicine, up to 8 generic or brand equivalents sold in East Africa with the same active ingredient, its most important interactions, and a two-sentence summary. Medicine: ${names[0]}.`)
  + ' Use standard references (BNF, WHO). Say nothing you are not sure of; if the medicine is not known to you, say so in the summary and leave the lists empty.';

// ---------- cleaners ----------
// eslint-disable-next-line no-control-regex -- control characters out of model text on purpose
const str = (v: any, n = 80) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const conf = (v: any) => { const n = Number(v); return Number.isFinite(n) ? Math.round(Math.min(1, Math.max(0, n > 1 ? n / 100 : n)) * 100) / 100 : 0; };
// ai-routes' cleaners drop what has no name, so confidence and directions are carried by the same rule
const named = (raw: any) => (Array.isArray(raw) ? raw : []).filter((x: any) => str(x?.name, 120));
export function cleanScan(kind: string, raw: any) {
  if (kind === 'invoice') {
    const src = named(raw?.lines);
    return { kind, lines: cleanInvoiceLines({ lines: src }).map((l: any, i: number) => ({ ...l, confidence: conf(src[i]?.confidence), match: catalogMatch(l.name) })) };
  }
  const src = named(raw?.items), rx = cleanPrescription({ prescriber: raw?.prescriber, items: src });
  return { kind, prescriber: rx.prescriber, items: rx.items.map((x: any, i: number) => ({ ...x, directions: str(src[i]?.directions, 120), confidence: conf(src[i]?.confidence), match: catalogMatch(x.name) })) };
}
const SEVERITY = ['major', 'moderate', 'minor'];
export function cleanDrugInfo(raw: any) {
  const names = (v: any, n: number) => [...new Set((Array.isArray(v) ? v : []).map((x: any) => str(x)).filter(Boolean))].slice(0, n);
  return {
    ingredients: names(raw?.ingredients, 10), equivalents: names(raw?.equivalents, 8), summary: str(raw?.summary, 600),
    interactions: (Array.isArray(raw?.interactions) ? raw.interactions : []).map((x: any) => ({ drugs: names(x?.drugs, 4), severity: SEVERITY.includes(x?.severity) ? x.severity : 'moderate', effect: str(x?.effect, 300), advice: str(x?.advice, 300) }))
      .filter((x: any) => x.effect).sort((a: any, b: any) => SEVERITY.indexOf(a.severity) - SEVERITY.indexOf(b.severity)).slice(0, 15),
  };
}
/** Medicine names as the cache and the model see them: lower-case letters, digits and strengths only, sorted, each once */
export const drugNames = (v: any) => [...new Set((Array.isArray(v) ? v : [v]).map((x: any) => String(x ?? '').toLowerCase().normalize('NFD').replace(/[^a-z0-9%.+/ -]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)).filter((x) => /[a-z]{3}/.test(x)))].sort().slice(0, 8);
export const drugKey = (mode: string, names: string[]) => `v1|${mode}|${names.join('|')}`;

// ---------- the routes ----------
/** can(perm) → Promise<boolean>, as in ai-routes.ts. Returns a Response, or null for any other path. */
export async function geminiRoutes(env: any, path: string, body: any, tenant: string, can: any, json: any) {
  if (!GEMINI_PATHS.has(path)) return null;
  if (!geminiOn(env)) return json({ error: 'This AI is not set up on this cloud.', fallback: true }, 503);
  const db = env.DB, models = modelsOf(env), { day } = eatDay();
  const spent = (what: string) => json({ error: `This pharmacy has used today's ${what}. It starts again at midnight.`, fallback: true, daily: true }, 429);
  const ask = async (kind: 'vision' | 'texts', q: any) => {
    try {
      const a = await askGemini(env, q);
      return { raw: firstJson(a.text), sources: a.sources };
    } catch (e: any) {
      if (e.gemini) await giveBack(db, tenant, kind, day);
      if (!e.gemini) throw fail(502, 'The AI answer could not be read. Try again.');
      throw e;
    }
  };
  try {
    if (path === '/api/ai/scan') {
      const kind = body?.kind;
      if (kind !== 'invoice' && kind !== 'prescription') return json({ error: 'kind must be "invoice" or "prescription".' }, 400);
      if (kind === 'invoice' ? !(await can('stock.receive')) : !((await can('pos.sell')) || (await can('prescriptions')))) return json({ error: kind === 'invoice' ? 'Only staff who receive stock can read invoices.' : 'Only staff who sell or dispense can read prescriptions.' }, 403);
      const m = IMAGE.exec(String(body?.image || ''));
      if (!m || m[2].length > 2_800_000) return json({ error: 'Send a JPG, PNG or WebP image under 2 MB.' }, 400);
      // the apps crop the patient out before sending and say so; a prescription without that is not passed on
      if (kind === 'prescription' && body.cropped !== true) return json({ error: 'Crop the prescription to the medicines first, leaving out the patient.' }, 400);
      if (!(await takeDaily(db, tenant, 'vision', day))) return spent('AI photos');
      const { raw } = await ask('vision', { model: models.scan, image: body.image, schema: kind === 'invoice' ? INVOICE_SCHEMA : RX_SCHEMA, maxTokens: 12000, timeout: 60000,
        prompt: kind === 'invoice' ? withTextLayer(INVOICE_PROMPT, textLayer(body.text)) : RX_PROMPT });
      return json({ ...cleanScan(kind, raw), model: models.scan });
    }
    if (path === '/api/ai/omnibar') {
      const text = str(body?.text, 300);
      if (!text) return json({ error: 'Type what you want to do.' }, 400);
      if (!(await takeDaily(db, tenant, 'texts', day))) return spent('AI questions');
      const { raw } = await ask('texts', { model: models.omnibar, prompt: COMMAND_PROMPT + text, schema: COMMAND_SCHEMA, maxTokens: 1500, timeout: 12000 });
      const query = str(raw?.query, 80);
      if (raw?.action === 'SEARCH' && query) return json({ action: 'SEARCH', query, match: catalogMatch(query), model: models.omnibar });
      const c: any = cleanCommand(raw);
      if (c.action === 'ADD_ITEMS') {
        if (!(await can('pos.sell'))) return json({ action: 'SEARCH', query: c.items[0].name, match: catalogMatch(c.items[0].name), model: models.omnibar });
        c.items = c.items.map((x: any) => ({ ...x, match: catalogMatch(x.name) }));
      }
      return json({ ...c, model: models.omnibar });
    }
    // medicine information
    const mode = body?.mode === 'interactions' ? 'interactions' : 'info';
    let names = drugNames(body?.drugs);
    if (mode === 'info') names = names.slice(0, 1);
    if (names.length < (mode === 'interactions' ? 2 : 1)) return json({ error: mode === 'interactions' ? 'Need at least two medicines.' : 'Which medicine?' }, 400);
    // Google Search (GEMINI_GROUNDING=1): its terms don't let a searched answer be stored, so those are never cached.
    // Without it (the default) each answer is kept once for every pharmacy.
    const search = env.GEMINI_GROUNDING === '1';
    const k = drugKey(mode, names);
    if (!search) {
      const hit = await db.prepare('SELECT v, model FROM ai_drug_cache WHERE k = ?1 AND at > ?2').bind(k, Date.now() - CACHE_DAYS * 864e5).first();
      if (hit) { try { return json({ ...JSON.parse(hit.v), drugs: names, mode, sources: [], cached: true, model: hit.model }); } catch { /* unreadable: ask again */ } }
    }
    if (!(await takeDaily(db, tenant, 'texts', day))) return spent('AI questions');
    const { raw, sources } = await ask('texts', { model: models.drugInfo, search, schema: DRUG_SCHEMA, maxTokens: 3000, timeout: 25000,
      prompt: drugPrompt(mode, names) + (search ? ' Reply with ONLY this JSON: {"ingredients":[""],"equivalents":[""],"interactions":[{"drugs":["",""],"severity":"major|moderate|minor","effect":"","advice":""}],"summary":""}' : '') });
    const info = cleanDrugInfo(raw);
    if (!info.summary && !info.interactions.length) throw fail(502, 'The AI gave no usable answer. Try again.');
    if (!search) await db.prepare('INSERT INTO ai_drug_cache (k, v, model, at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(k) DO UPDATE SET v = ?2, model = ?3, at = ?4').bind(k, JSON.stringify(info), models.drugInfo, Date.now()).run();
    return json({ ...info, drugs: names, mode, sources, cached: false, model: models.drugInfo });
  } catch (e: any) {
    if (e.gemini) return json({ error: e.message, fallback: true }, e.status);
    throw e;
  }
}

/** Nightly: usage older than 60 days and answers past their time go */
export async function pruneAi(db: any, now = Date.now()) {
  await db.prepare('DELETE FROM ai_usage_daily WHERE day < ?1').bind(new Date(now - 60 * 864e5).toISOString().slice(0, 10)).run();
  await db.prepare('DELETE FROM ai_drug_cache WHERE at < ?1').bind(now - CACHE_DAYS * 864e5).run();
}
