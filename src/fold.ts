// Folding of medicine names for search, shared by the app (src/search.ts), its search worker and the cloud
// (worker/gemini.ts). No browser features here.

/** Lower-case, accents and punctuation gone, strengths joined ("500 mg" → "500mg"), spelling variants folded */
// fold is pure and runs for every medicine on every keystroke: answers are remembered (names repeat), the memory is
// emptied when it grows large so it never keeps more than a few MB
const folded = new Map();
export function fold(s: string) {
  const key = String(s || '');
  let v = folded.get(key);
  if (v === undefined) {
    if (folded.size > 60000) folded.clear();
    v = foldNow(key);
    folded.set(key, v);
  }
  return v;
}
function foldNow(s: string) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9%.]+/g, ' ').replace(/(\d)\s+(mg|mcg|g|ml|iu|%)\b/g, '$1$2')
    .replace(/ph/g, 'f').replace(/ae|oe/g, 'e').replace(/y/g, 'i').replace(/ck/g, 'k')
    .replace(/([a-z])\1+/g, '$1').replace(/\s+/g, ' ').trim();
}

/** One searchable string per medicine (built once, reused for every keystroke) */
export function searchKey(p: any) {
  // aliases: the names (and barcodes) of medicines merged into this one, so they are still found
  return fold([p.name, p.generic, p.ingredients, p.strength, p.form, p.category, p.barcode, ...(Array.isArray(p.aliases) ? p.aliases : [])].filter(Boolean).join(' '));
}
