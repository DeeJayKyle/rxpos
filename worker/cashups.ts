// Shift cash-ups as rows the cloud can report on (23 Dec 2026): one per closed shift, written in the same transaction
// as the shift itself (worker/syncpush.ts) and always read back from the stored shift, so it can't disagree with it.
// The shift record stays the pharmacy's own record; this table is only for the owner's evening summary.
export const CASHUP_DDL = [
  `CREATE TABLE shift_cashups (tenant TEXT NOT NULL, shift_id TEXT NOT NULL, branch_id TEXT, cashier TEXT, opened_at TEXT, closed_at TEXT NOT NULL, blind INTEGER NOT NULL DEFAULT 0,
    expected_cash INTEGER, counted_cash INTEGER, expected_mtn INTEGER, counted_mtn INTEGER, expected_airtel INTEGER, counted_airtel INTEGER, variance INTEGER, PRIMARY KEY (tenant, shift_id))`,
  'CREATE INDEX shift_cashups_day ON shift_cashups(tenant, closed_at)',
];

/** The statements that bring the row of shift [id] in line with the stored shift (run after the shift's own write) */
export function cashupStatements(db: any, tenant: string, id: string) {
  const f = (p: string) => `json_extract(rec, '$.${p}')`;
  return [
    db.prepare('DELETE FROM shift_cashups WHERE tenant = ?1 AND shift_id = ?2').bind(tenant, id),
    db.prepare(`INSERT INTO shift_cashups (tenant, shift_id, branch_id, cashier, opened_at, closed_at, blind, expected_cash, counted_cash, expected_mtn, counted_mtn, expected_airtel, counted_airtel, variance)
      SELECT tenant, id, COALESCE(${f('branchId')}, 'main'), ${f('user')}, ${f('openedAt')}, ${f('closedAt')}, COALESCE(${f('blind')}, 0), ${f('expected')}, ${f('counted')},
        ${f('momo.mtn.expected')}, ${f('momo.mtn.counted')}, ${f('momo.airtel.expected')}, ${f('momo.airtel.counted')},
        COALESCE(${f('variance')}, 0) + COALESCE(${f('momo.mtn.variance')}, 0) + COALESCE(${f('momo.airtel.variance')}, 0)
      FROM records WHERE tenant = ?1 AND k = ?2 AND deleted = 0 AND ${f('closedAt')} IS NOT NULL AND COALESCE(${f('rebuilt')}, 0) = 0`).bind(tenant, 'shifts|' + id),
  ];
}

/** The day's cash-ups for the owner's summary: how many balanced, and each that didn't, biggest first */
export async function cashupsBetween(db: any, tenant: string, startIso: string, endIso: string) {
  const { results } = await db.prepare('SELECT * FROM shift_cashups WHERE tenant = ?1 AND closed_at >= ?2 AND closed_at < ?3 ORDER BY closed_at').bind(tenant, startIso, endIso).all();
  const part = (r: any, k: string) => (r['counted_' + k] == null || r['expected_' + k] == null ? 0 : r['counted_' + k] - r['expected_' + k]);
  const rows = (results || []).map((r: any) => ({ cashier: r.cashier || '', branchId: r.branch_id, blind: !!r.blind, cash: part(r, 'cash'), mtn: part(r, 'mtn'), airtel: part(r, 'airtel') }));
  const size = (r: any) => Math.abs(r.cash) + Math.abs(r.mtn) + Math.abs(r.airtel);
  const off = rows.filter((r: any) => size(r) > 0).sort((a: any, b: any) => size(b) - size(a));
  return { count: rows.length, balanced: rows.length - off.length, off };
}
/** Those cash-ups as lines of the summary */
export function cashupLines(c: any, money: (n: any) => string) {
  if (!c?.count) return [];
  const say = (label: string, v: number) => (v ? `${label} ${v > 0 ? 'over' : 'short'} ${money(Math.abs(v))}` : '');
  return ['', `Shift cash-ups: ${c.count} (${c.balanced} balanced)`, ...c.off.slice(0, 8).map((r: any) => `  ${r.cashier || 'Unknown'}: ${[say('cash', r.cash), say('MTN MoMo', r.mtn), say('Airtel Money', r.airtel)].filter(Boolean).join(', ')}`)];
}
