// 1.47 compressed uploads: a request body may come gzip-compressed (the apps send big sync pushes that way). The cloud
// and the Hub (the same code, server/hub.mjs) recognise it by gzip's first two bytes, so an older app's plain JSON and
// a compressed body both work, whatever the Content-Encoding header says or a proxy did to it. Unpacked bodies are
// capped, so a small compressed upload cannot unpack into something huge.

/** The most a request body may unpack to (bytes) */
export const MAX_UNPACKED = 64 * 1024 * 1024;

const isGzip = (b: Uint8Array) => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;

/** The request's JSON body, unpacked when it was gzip-compressed; null when it is missing or not JSON. Throws a 413
 *  error when it unpacks to more than [max]. */
export async function readJsonBody(req: Request, max = MAX_UNPACKED): Promise<any> {
  let bytes: Uint8Array;
  try { bytes = new Uint8Array(await req.arrayBuffer()); } catch { return null; }
  if (isGzip(bytes)) bytes = await gunzip(bytes, max);
  if (!bytes.length) return null;
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; }
}

async function gunzip(bytes: Uint8Array, max: number): Promise<Uint8Array> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > max) { await reader.cancel().catch(() => {}); throw Object.assign(new Error('The upload is too large.'), { status: 413 }); }
      parts.push(value);
    }
  } catch (e: any) {
    if (e?.status === 413) throw e;
    return new Uint8Array(0); // not really gzip, or cut short: treated as a bad request
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
