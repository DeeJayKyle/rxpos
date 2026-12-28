// Chat files and photos: upload in pieces, signed downloads, tidying (split out of worker/index.ts, 2026-12; code unchanged)
import { hmacKey, te, b64url, json, hex, safeEqual, cors } from './index.ts';


// ---------- attachments in team messages (photos, PDFs, videos, audio, spreadsheets, voice notes) ----------
// Stored in the pharmacy's own database in pieces of up to 700 KB; links are signed so only people given the link can open them.
const MAX_FILE = 15 * 1024 * 1024;

// Images are restricted to raster formats and never SVG: an SVG served inline on the app origin is a stored-XSS vector.
const IMAGE_TYPES = new Set<any>(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

const FILE_TYPES = /^(image\/(png|jpeg|webp|gif)$|video\/|audio\/|application\/pdf$|text\/csv$|application\/vnd\.ms-excel$|application\/vnd\.openxmlformats-officedocument\.(spreadsheetml|wordprocessingml|presentationml)\.|application\/msword$|application\/vnd\.oasis\.opendocument\.)/;

/** The first bytes really are the image type they claim (so a .png that is actually SVG/HTML is rejected). */
function imageMagicOk(type: string, b: Uint8Array | number[]) {
  if (type === 'image/png') return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  if (type === 'image/jpeg') return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (type === 'image/gif') return b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38;
  if (type === 'image/webp') return b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;
  return false;
}

async function fileSig(env: any, tenant: string, id: string) {
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env), te.encode('file:' + tenant + ':' + id));
  return b64url(sig).slice(0, 24);
}

// 2026-11 audit: an upload belongs to whoever began it. Before, any colleague could send pieces under an id that was
// already in use and replace a finished file behind its signed link; the pieces' sizes were never added up (40 pieces
// of 800 KB passed a "15 MB" file) and pieces of abandoned uploads stayed for ever. Now: the first piece starts an
// upload owned by its sender; the others must come from them, in order (a repeat of the last one is fine, for a
// retry); the bytes must add up to the size declared, and match its SHA-256 when the app sends one; a finished file is
// never replaced; each pharmacy has a storage allowance; unfinished uploads are removed after a day (pruneUploads).
const FILE_PIECE_MAX = 800 * 1024;

const uploadsQuota = (env: any) => (Number(env.FILES_QUOTA_MB) || 2048) * 1024 * 1024;

export async function uploadChunk(env: any, body: any, who: any) {
  const db = env.DB;
  const id = String(body.id || ''), n = Number(body.n), chunks = Number(body.chunks), size = Number(body.size);
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(id) || !Number.isInteger(n) || !Number.isInteger(chunks) || n < 0 || chunks < 1 || n >= chunks || chunks > 40) return json({ error: 'Bad upload' }, 400);
  if (!(size > 0) || size > MAX_FILE) return json({ error: 'Files can be up to 15 MB.' }, 413);
  if (chunks > Math.ceil(size / (64 * 1024)) + 1) return json({ error: 'Bad upload' }, 400); // pieces far smaller than any app sends
  const type = String(body.type || 'application/octet-stream').split(';')[0];
  if (!FILE_TYPES.test(type)) return json({ error: 'That kind of file can’t be shared here.' }, 415);
  let bytes;
  try { bytes = Uint8Array.from(atob(String(body.data || '')), (c) => c.charCodeAt(0)); } catch { return json({ error: 'Bad upload piece' }, 400); }
  if (!bytes.length || bytes.length > FILE_PIECE_MAX) return json({ error: 'Bad upload piece' }, 400);
  const by = who.uid || '';
  if (await db.prepare('SELECT 1 x FROM files WHERE tenant = ?1 AND id = ?2').bind(who.tenant, id).first('x')) return json({ error: 'That file is already shared. Send it again as a new file.' }, 409);
  let up = await db.prepare('SELECT * FROM file_uploads WHERE tenant = ?1 AND id = ?2').bind(who.tenant, id).first();
  if (up && up.by_uid !== by) return json({ error: 'Someone else is sending a file with this name. Send it again.' }, 409);
  if (n === 0) {
    // The first piece of an image must have that image's magic bytes, so a disguised SVG/HTML can't be stored.
    if (IMAGE_TYPES.has(type) && !imageMagicOk(type, bytes)) return json({ error: 'That image could not be read.' }, 415);
    if (!up || up.next > 1 || up.size !== size || up.chunks !== chunks || up.type !== type) {
      // 2026-11-17 audit: uploads under way count too (several started at once used to pass a check of finished files
      // only), and one person has at most 5 unfinished at a time; the total is checked again when a file completes
      const used = Number(await db.prepare('SELECT (SELECT COALESCE(SUM(size), 0) FROM files WHERE tenant = ?1) + (SELECT COALESCE(SUM(size), 0) FROM file_uploads WHERE tenant = ?1 AND id <> ?2) s').bind(who.tenant, id).first('s')) || 0;
      const open = Number(await db.prepare('SELECT COUNT(*) c FROM file_uploads WHERE tenant = ?1 AND by_uid = ?2 AND id <> ?3').bind(who.tenant, by, id).first('c')) || 0;
      if (open >= 5) return json({ error: 'You are already sending 5 files. Wait for them to finish.' }, 429);
      if (used + size > uploadsQuota(env)) return json({ error: 'This pharmacy’s file storage is full. Ask your RxPOS provider for more space, or share a smaller file.' }, 413);
      await db.batch([
        db.prepare('DELETE FROM file_chunks WHERE tenant = ?1 AND id = ?2').bind(who.tenant, id),
        db.prepare('INSERT INTO file_uploads (tenant, id, by_uid, size, chunks, type, next, got, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, 0, ?7) ON CONFLICT(tenant, id) DO UPDATE SET by_uid = ?3, size = ?4, chunks = ?5, type = ?6, next = 0, got = 0, at = ?7')
          .bind(who.tenant, id, by, size, chunks, type, Date.now()),
      ]);
      up = { by_uid: by, size, chunks, type, next: 0, got: 0 };
    }
  } else if (!up || up.size !== size || up.chunks !== chunks || up.type !== type) return json({ error: 'That upload was not started (or has expired). Send the file again.' }, 409);
  if (n > up.next) return json({ error: 'A piece of the file is missing. Send the file again.' }, 409);
  const before = n < up.next ? Number(await db.prepare('SELECT length(data) l FROM file_chunks WHERE tenant = ?1 AND id = ?2 AND n = ?3').bind(who.tenant, id, n).first('l')) || 0 : 0;
  const got = up.got - before + bytes.length;
  if (got > size) return json({ error: 'The file is bigger than it said. Send it again.' }, 400);
  const next = n === up.next ? up.next + 1 : up.next;
  await db.batch([
    db.prepare('INSERT OR REPLACE INTO file_chunks (tenant, id, n, data) VALUES (?1, ?2, ?3, ?4)').bind(who.tenant, id, n, bytes),
    db.prepare('UPDATE file_uploads SET next = ?3, got = ?4, at = ?5 WHERE tenant = ?1 AND id = ?2').bind(who.tenant, id, next, got, Date.now()),
  ]);
  if (n === chunks - 1 && next === chunks) {
    const fail = async (msg: string) => { await db.batch([db.prepare('DELETE FROM file_chunks WHERE tenant = ?1 AND id = ?2').bind(who.tenant, id), db.prepare('DELETE FROM file_uploads WHERE tenant = ?1 AND id = ?2').bind(who.tenant, id)]); return json({ error: msg }, 400); };
    if (got !== size) return fail('The file arrived incomplete. Send it again.');
    const { results } = await db.prepare('SELECT data FROM file_chunks WHERE tenant = ?1 AND id = ?2 ORDER BY n').bind(who.tenant, id).all();
    const all = new Uint8Array(size);
    let o = 0;
    for (const r of results || []) { const b = new Uint8Array(r.data); all.set(b, o); o += b.length; }
    const digest = hex(await crypto.subtle.digest('SHA-256', all));
    const sent = String(body.sha256 || '').toLowerCase();
    if (sent && sent !== digest) return fail('The file was damaged on the way. Send it again.');
    const done = Number(await db.prepare('SELECT COALESCE(SUM(size), 0) s FROM files WHERE tenant = ?1').bind(who.tenant).first('s')) || 0;
    if (done + size > uploadsQuota(env)) return fail('This pharmacy’s file storage is full. Ask your RxPOS provider for more space, or share a smaller file.');
    await db.batch([
      db.prepare('INSERT INTO files (tenant, id, name, type, size, chunks, by_uid, at, sha256) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)')
        .bind(who.tenant, id, String(body.name || 'file').slice(0, 120), type, size, chunks, by, Date.now(), digest),
      db.prepare('DELETE FROM file_uploads WHERE tenant = ?1 AND id = ?2').bind(who.tenant, id),
    ]);
    return json({ ok: true, done: true, sha256: digest, path: '/api/files/' + who.tenant + '/' + id + '/' + (await fileSig(env, who.tenant, id)) });
  }
  return json({ ok: true });
}

/** Daily: pieces of uploads nobody finished within a day */
export async function pruneUploads(db: any) {
  const old = Date.now() - 864e5;
  await db.batch([
    db.prepare('DELETE FROM file_chunks WHERE EXISTS (SELECT 1 FROM file_uploads u WHERE u.tenant = file_chunks.tenant AND u.id = file_chunks.id AND u.at < ?1)').bind(old),
    db.prepare('DELETE FROM file_uploads WHERE at < ?1').bind(old),
  ]);
}

export async function downloadFile(env: any, tenant: string, id: string, sig: string) {
  if (!safeEqual(sig, await fileSig(env, tenant, id))) return json({ error: 'Not found' }, 404);
  const meta = await env.DB.prepare('SELECT name, type, size, chunks FROM files WHERE tenant = ?1 AND id = ?2').bind(tenant, id).first();
  if (!meta) return json({ error: 'Not found' }, 404);
  const { results } = await env.DB.prepare('SELECT data FROM file_chunks WHERE tenant = ?1 AND id = ?2 ORDER BY n').bind(tenant, id).all();
  const parts = results.map((r: any) => new Uint8Array(r.data));
  const out = new Uint8Array(parts.reduce((a: any, p: any) => a + p.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  const safeName = String(meta.name).replace(/[^\w. -]+/g, '_');
  // Raster images may show inline; everything else downloads. Either way nosniff + a locked-down CSP stop the browser
  // from treating the bytes as script/HTML on the app's origin.
  const inline = IMAGE_TYPES.has(meta.type);
  return new Response(out, { headers: {
    'Content-Type': meta.type,
    'Content-Length': String(out.length),
    'Content-Disposition': (inline ? 'inline' : 'attachment') + '; filename="' + safeName + '"',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'",
    'Cache-Control': 'private, max-age=31536000, immutable',
    ...cors,
  } });
}
