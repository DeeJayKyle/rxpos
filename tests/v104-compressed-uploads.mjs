// 1.47 compressed uploads: a big sync push goes gzip-compressed once the cloud (or Hub) says it reads them; plain JSON
// keeps working for older apps; a broken or oversized compressed body is refused. Fictional data only.
//   node tests/v104-compressed-uploads.mjs <base> <ownerKey>
import zlib from 'node:zlib';
const [base, ownerKey] = process.argv.slice(2);
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  ' + String(x).slice(0, 300) : ''}`); };
const owner = (p, body) => fetch(base + '/api/owner' + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ownerKey }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
const send = async (body, tok, { gzip = false, raw = null } = {}) => {
  const data = raw || (gzip ? zlib.gzipSync(JSON.stringify(body)) : JSON.stringify(body));
  const r = await fetch(base + '/api/sync', { method: 'POST', headers: { 'Content-Type': gzip || raw ? 'application/octet-stream' : 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: data });
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
};

const slug = 'gzip-test-' + Date.now().toString(36);
const t = (await owner('/tenants', { name: 'Gzip Upload Pharmacy', slug, admin: { name: 'Gus Admin', email: 'gus@gzip.rx', password: 'gus-pass-123' } })).tenant;
const login = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'gus@gzip.rx', password: 'gus-pass-123', tenant: slug }) }).then((r) => r.json());
const tok = login.token;
check('a test pharmacy and its sign-in', !!tok, JSON.stringify(login).slice(0, 120));

const now = Date.now();
const people = (from, n) => Array.from({ length: n }, (_, i) => ({ t: 'customers', id: `gz-${from + i}`, rec: { id: `gz-${from + i}`, name: `Customer ${from + i}`, notes: 'Made-up text '.repeat(40), updatedAt: new Date(now + i).toISOString() }, at: new Date(now + i).toISOString() }));

// a plain push (as every app before 1.47 sends): still read, and the reply says compressed uploads are welcome
const plain = await send({ deviceId: 'gz-dev-1', since: 0, changes: people(0, 50) }, tok);
check('a plain JSON push is read as before', plain.status === 200 && plain.applied === 50, JSON.stringify({ s: plain.status, a: plain.applied, e: plain.error }));
check('…and the reply says this cloud reads compressed uploads', plain.gzipUploads === true);

// a compressed push of 400 records
const big = { deviceId: 'gz-dev-1', since: plain.cursor, changes: people(100, 400) };
const packed = zlib.gzipSync(JSON.stringify(big));
check('the compressed push is much smaller than the plain one', packed.length * 5 < JSON.stringify(big).length, `${packed.length} vs ${JSON.stringify(big).length} bytes`);
const gz = await send(big, tok, { gzip: true });
check('a gzip-compressed push is read and saved', gz.status === 200 && gz.applied === 400, JSON.stringify({ s: gz.status, a: gz.applied, e: gz.error }));

// another device sees every record, exactly as sent
let all = [], since = 0;
for (let i = 0; i < 20; i++) { const r = await send({ deviceId: 'gz-dev-2', since, changes: [] }, tok); all.push(...r.changes); since = r.cursor; if (!r.more) break; }
const mine = all.filter((c) => c.t === 'customers' && String(c.id).startsWith('gz-'));
check('another device receives all 450 customers', mine.length === 450, mine.length);
const n123 = mine.find((c) => c.id === 'gz-123');
check('…word for word', n123?.rec?.name === 'Customer 123' && n123.rec.notes === 'Made-up text '.repeat(40));

// refused: not signed in, a broken compressed body, a body that unpacks to more than the cap
check('a compressed push still needs a sign-in', (await send(big, '', { gzip: true })).status === 401);
const broken = Buffer.concat([packed.subarray(0, 40), Buffer.alloc(30, 7)]);
const bad = await send(null, tok, { raw: broken });
check('a broken compressed body is a bad request, and nothing is saved', bad.status === 400, bad.status);
const bomb = zlib.gzipSync(Buffer.concat([Buffer.from('{"deviceId":"gz-dev-1","changes":[],"pad":"'), Buffer.alloc(70 * 1024 * 1024, 32), Buffer.from('"}')]));
const boom = await send(null, tok, { raw: bomb });
check('a small upload that unpacks to more than 64 MB is refused (413)', boom.status === 413, `${boom.status} (${bomb.length} bytes sent)`);
const after = await send({ deviceId: 'gz-dev-1', since: 0, changes: [] }, tok);
check('the cloud carries on normally afterwards', after.status === 200 && Array.isArray(after.changes));

await owner('/tenants/' + t.id + '/delete', { confirm: slug });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
