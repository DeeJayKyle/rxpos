// The apps people download (1.53.1): RxPOS-Setup.exe and RxPOS-Android.apk, in the APPS bucket (R2) and served at
// /api/app/<file>. Each release puts them there (.github/workflows/build.yml → deploy). The GitHub repository is private,
// so its release links gave everyone else "not found". Public and read only; names are plain file names, so nothing in a
// folder of the bucket (snapshots/, windows/: pharmacies' ready-made downloads) can be reached here.

/** "bytes=0-99", "bytes=100-" or "bytes=-50" as { offset, length }; null: not a range we serve; 'bad': past the end */
export function rangeOf(header: string | null, size: number): { offset: number; length: number } | null | 'bad' {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim());
  if (!m || (!m[1] && !m[2])) return null;
  if (!m[1]) { const n = Math.min(Number(m[2]), size); return n ? { offset: size - n, length: n } : 'bad'; }
  const from = Number(m[1]), to = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (m[2] && Number(m[2]) < from) return null;
  return from >= size ? 'bad' : { offset: from, length: to - from + 1 };
}

export async function appFile(env: any, name: string, req: Request, cors: Record<string, string>) {
  const missing = () => new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (!env.APPS || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/.test(name)) return missing();
  const head = await env.APPS.head(name);
  if (!head) return missing();
  const manifest = name.endsWith('.json');
  const headers: Record<string, string> = {
    ...cors,
    'Content-Type': manifest ? 'application/json' : name.endsWith('.apk') ? 'application/vnd.android.package-archive' : 'application/octet-stream',
    'Content-Length': String(head.size),
    ETag: head.httpEtag,
    'X-Content-Type-Options': 'nosniff',
    // the same name holds the newest release, so a copy is kept only briefly; no-transform keeps the size for resuming
    'Cache-Control': manifest ? 'no-store' : 'public, max-age=300, no-transform',
  };
  if (!manifest) { headers['Accept-Ranges'] = 'bytes'; headers['Content-Disposition'] = `attachment; filename="${name}"`; }
  if (req.method === 'HEAD') return new Response(null, { status: 200, headers });
  // a download that stopped goes on from where it was, unless the file has changed since (If-Range)
  const same = req.headers.get('If-Range');
  const range = manifest || (same && same !== head.httpEtag) ? null : rangeOf(req.headers.get('Range'), head.size);
  if (range === 'bad') return new Response(null, { status: 416, headers: { ...cors, 'Content-Range': `bytes */${head.size}` } });
  // onlyIf: a new release arriving between the two reads must not mix two files
  const obj = await env.APPS.get(name, { onlyIf: { etagMatches: head.etag }, ...(range ? { range } : {}) });
  if (!obj) return missing();
  if (!obj.body) return new Response(JSON.stringify({ error: 'A new version has just arrived. Start the download again.' }), { status: 503, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Retry-After': '2' } });
  if (!range) return new Response(obj.body, { status: 200, headers });
  return new Response(obj.body, { status: 206, headers: { ...headers, 'Content-Length': String(range.length), 'Content-Range': `bytes ${range.offset}-${range.offset + range.length - 1}/${head.size}` } });
}
