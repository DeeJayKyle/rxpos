// Makes a libSQL / Turso client look like Cloudflare D1, so the RxPOS cloud runs unchanged on either database.
// Only the parts of the D1 API that worker/index.ts uses: prepare().bind().first()/all()/run() and batch().
// libSQL is open source (MIT) and can be self-hosted (sqld) or used on Turso's free plan.

import type { Client } from '@libsql/client/web';

const toObjects = (rs: any) => rs.rows.map((row: any) => Object.fromEntries(rs.columns.map((c: any, i: string | number) => [c, row[i]])));

class Statement {
  declare client: any;
  declare sql: any;
  declare args: any[];
  constructor(client: any, sql: any, args: any[] = []) { this.client = client; this.sql = sql; this.args = args; }
  bind(...args: any[]) { return new Statement(this.client, this.sql, args.map((a) => (a === undefined ? null : a))); }
  get stmt() { return { sql: this.sql, args: this.args }; }
  async all() { return { results: toObjects(await this.client.execute(this.stmt)) }; }
  async first(col: string | number) {
    const row = toObjects(await this.client.execute(this.stmt))[0];
    if (!row) return null;
    return col ? row[col] ?? null : row;
  }
  async run() { const rs = await this.client.execute(this.stmt); return { meta: { changes: rs.rowsAffected } }; }
}

export function d1FromLibsql(client: Client) {
  return {
    prepare: (sql: any) => new Statement(client, sql),
    // D1 runs a batch as one transaction; so does libSQL's batch ("write" by default, "read" for read-only batches)
    async batch(stmts: any[], mode: any = 'write') {
      if (!stmts.length) return [];
      const out = await client.batch(stmts.map((s) => s.stmt), mode);
      return out.map((rs) => ({ results: toObjects(rs), meta: { changes: rs.rowsAffected } }));
    },
  };
}
