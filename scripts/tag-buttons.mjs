// Buttons are coloured by what they do (styles/meaning.css, 1.53): this puts data-act on every .btn in the app, from its
// words, else its icon. Run after adding buttons: node scripts/tag-buttons.mjs (tests/unit-button-colours.mjs asks for it).
// A data-act written by hand is kept. --check only lists what is missing.
import fs from 'node:fs'; import path from 'node:path'; import ts from 'typescript';
const RULES = [ // first match wins; the words are what staff read on the button
  ['stop', /\breset (all|data)\b/i],
  ['file', /^(add|new|take|choose|change|upload)\b.*\b(photo|picture|image|logo)\b/i],
  ['go', /^(save|add|new|create|use|approve|receive into|start|sign in|continue|put|refill|renew|next customer|keep)\b(?!.*\bpayment\b)/i],
  ['view', /^(review|label)/i],
  ['send', /^(mark as sent|forward)/i],
  ['stop', /\b(delete|remove|void|discard|write off|reject|block|suspend|log ?out|sign out|cancel (the )?(sale|order|count|transfer|proforma)|empty|wipe|disconnect|hang up|end call)\b/i],
  ['money', /\b(charge|pay|paid|payment|take payment|cash|deposit|withdraw|repay|settle|refund|voucher)\b/i],
  ['send', /\b(send|sms|whatsapp|message|e-?mail|call|remind|share|reply|chat)\b/i],
  ['file', /\b(download|export|import|upload|csv|excel|pdf|backup|attach|photo|picture|scan|choose (a )?file|snap)\b/i],
  ['view', /\b(print|preview|view|show|see|open|details|receipt|report|history|search|find|look|statement|labels?)\b/i],
  ['go', /\b(add|new|save|create|receive|approve|confirm|accept|done|finish|complete|yes|start|register|issue|dispense|hand over|sell|submit|apply|record|ok|use|sign in|continue|turn on|unlock|post|book|join)\b/i],
  ['change', /\b(close shift|restore|edit|change|adjust|undo|reopen|return|move|transfer|rename|reset|replace|update|set|count|refresh|retry|try again|pause|hold|convert|reorder|order|turn off|swap|copy|duplicate|check|sync|fix)\b/i],
];
const ICONS = { Trash2: 'stop', Ban: 'stop', PhoneOff: 'stop', LogOut: 'stop', Banknote: 'money', Wallet: 'money', Send: 'send', MessageCircle: 'send', Phone: 'send', Mail: 'send', Share2: 'send', Download: 'file', Upload: 'file', Camera: 'file', FileUp: 'file', ImageUp: 'file', Paperclip: 'file', Printer: 'view', Search: 'view', ExternalLink: 'view', Plus: 'go', Check: 'go', Save: 'go', CheckCircle2: 'go', PlayCircle: 'go', Pencil: 'change', RefreshCw: 'change', Undo2: 'change', RotateCcw: 'change' };
export function tagFile(src, name) {
  const sf = ts.createSourceFile(name, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), out = [];
  const words = (n, bag) => {
    if (ts.isJsxText(n)) bag.t.push(n.text.trim());
    else if (ts.isJsxExpression(n) && n.expression) lit(n.expression, bag);
    else if (ts.isJsxElement(n)) n.children.forEach((c) => words(c, bag));
    else if (ts.isJsxFragment(n)) n.children.forEach((c) => words(c, bag));
    else if (ts.isJsxSelfClosingElement(n)) bag.i.push(n.tagName.getText(sf));
  };
  const lit = (e, bag) => {
    if (ts.isStringLiteralLike(e)) bag.t.push(e.text);
    else if (ts.isTemplateExpression(e)) bag.t.push(e.head.text, ...e.templateSpans.map((s) => s.literal.text));
    else if (ts.isConditionalExpression(e)) { lit(e.whenFalse, bag); lit(e.whenTrue, bag); }
    else if (ts.isBinaryExpression(e)) { lit(e.right, bag); lit(e.left, bag); }
    else if (ts.isParenthesizedExpression(e)) lit(e.expression, bag);
    else if (ts.isJsxElement(e) || ts.isJsxFragment(e) || ts.isJsxSelfClosingElement(e)) words(e, bag);
  };
  const visit = (n) => {
    const open = ts.isJsxElement(n) ? n.openingElement : ts.isJsxSelfClosingElement(n) ? n : null;
    if (open) {
      const at = (k) => open.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText(sf) === k);
      const cls = at('className')?.initializer?.getText(sf) || '';
      if (/(^|["'`\s])btn(?=["'`\s])/.test(cls) && !at('data-act')) {
        const bag = { t: [], i: [] }; if (ts.isJsxElement(n)) n.children.forEach((c) => words(c, bag));
        const label = bag.t.filter(Boolean).join(' ');
        const aria = ['aria-label', 'title'].map((k) => at(k)?.initializer?.getText(sf) || '').join(' ');
        const act = /\bdanger/.test(cls) ? 'stop' : /^(cancel|close|back|not now|later|no|dismiss|hide|skip|fewer|more)\b/i.test(label.trim()) ? 'plain'
          : RULES.find(([, re]) => re.test(label))?.[0] || bag.i.map((i) => ICONS[i]).find(Boolean) || (!label && RULES.find(([, re]) => re.test(aria))?.[0]) || (/\bprimary\b/.test(cls) ? 'page' : 'plain');
        out.push({ pos: open.tagName.end, act, label, line: sf.getLineAndCharacterOfPosition(n.pos).line + 1 });
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf); return out;
}
const root = path.resolve(import.meta.dirname, '..'), check = process.argv.includes('--check');
const files = fs.globSync('src/**/*.tsx', { cwd: root }); let missing = 0;
for (const f of files) {
  const p = path.join(root, f); let s = fs.readFileSync(p, 'utf8'); const tags = tagFile(s, f);
  missing += tags.length;
  for (const t of tags) if (check) console.log(`${f}:${t.line} "${t.label}" has no data-act`); else if (process.env.LIST) console.log(t.act + '\t' + t.label.slice(0, 60) + '\t' + f + ':' + t.line);
  if (check || !tags.length) continue;
  for (const t of tags.reverse()) s = s.slice(0, t.pos) + ` data-act="${t.act}"` + s.slice(t.pos);
  fs.writeFileSync(p, s);
}
console.log(check ? `${missing} button(s) without data-act` : `${missing} button(s) tagged`);
if (check && missing) process.exit(1);
