// The cashier desk as React uses it (rules in src/cashierdesk.ts): the live lists for this branch, and what a person does
// with a token. The till, the Cashier desk page and the alerts share these, so a token is changed in one way only.
import { useEffect, useMemo, useState } from 'react';
import { useStore, put, del, audit, now, uid } from './store.tsx';
import { deskOn, deskSales, deskLists, deskHours, deskRecord, nextToken, lastToken, oldTokens, takenBy } from './cashierdesk.ts';
import { ask, toast } from './feedback.tsx';

const NONE = new Map<string, any>();

/** { on, waiting, expired, returned, paid, sales } at this branch; everything empty while the desk is off */
export function useDesk() {
  const { db, features, branchId } = useStore();
  const on = deskOn(features, db.settings, branchId);
  const [, tick] = useState(0); // tokens run out as time passes
  useEffect(() => { if (!on) return undefined; const t = setInterval(() => tick((n) => n + 1), 30000); return () => clearInterval(t); }, [on]);
  const sales = useMemo(() => (on ? deskSales(db.sales) : NONE), [on, db.sales]);
  const half = on ? Math.floor(Date.now() / 30000) : 0;
  const lists = useMemo(() => deskLists(on ? db : {}, branchId, sales), [on, db.drafts, sales, branchId, half]); // eslint-disable-line react-hooks/exhaustive-deps
  return { on, sales, ...lists };
}

const till = () => { try { let t = localStorage.getItem('rxpos-desk-till'); if (!t) localStorage.setItem('rxpos-desk-till', t = uid()); return t; } catch { return 'till'; } };

/** What a person can do with a token; each is one saved, audited step */
export function useDeskActions() {
  const { db, update, user, branchId, fmt } = useStore();
  const save = (fn: (d: any) => void) => update(fn).then(() => true, (e: any) => { toast('Not saved: ' + e.message, 'error'); return false; });
  const paidAlready = (d: any, id: string) => (d.sales || []).some((s: any) => s.desk?.id === id && !s.returnOf);
  /** the token as it is now, changed; nothing happens when it is gone, paid, or `ok` says no */
  const change = (id: string, patch: any, log?: [string, string], ok: (t: any) => boolean = () => true) => save((d) => {
    const t = d.drafts.find((x: any) => x.id === id);
    if (!t || paidAlready(d, id) || !ok(t)) throw new Error('this token was changed at another till');
    put(d, 'drafts', { ...t, ...patch });
    if (log) audit(d, user, log[0], `Token ${t.token}: ${log[1]}`, branchId);
  });
  return {
    /** a sale from the till becomes a token; → the saved token, or null */
    async send(snap: any, { mode, total, customerName }: any) {
      let rec: any = null;
      const key = `rxpos-desk-token:${branchId}`;
      const ok = await save((d) => {
        let last = null; try { last = JSON.parse(localStorage.getItem(key) as string); } catch { /* none */ }
        const at = now(), t = till();
        rec = deskRecord(snap, { user, branchId, mode, token: nextToken(d, { branchId, till: t, last, at }), till: t, total, customerName, hours: deskHours(d.settings || db.settings), at });
        for (const x of oldTokens(d)) del(d, 'drafts', x.id);
        put(d, 'drafts', rec);
        audit(d, user, 'Sent to cashier', `Token ${rec.token}: ${rec.count} item${rec.count === 1 ? '' : 's'}, ${fmt(total)}`, branchId);
      });
      if (!ok) return null;
      try { localStorage.setItem(key, JSON.stringify(lastToken(rec.token, rec.sentAt))); } catch { /* storage blocked */ }
      return rec;
    },
    /** a cashier opens it: held for them a few minutes, and it can't run out while they take the money */
    take: (t: any) => change(t.id, { taking: { byId: user.id, by: user.name, at: now() }, expiresAt: new Date(Math.max(Date.parse(t.expiresAt) || 0, Date.now() + 15 * 60000)).toISOString() }, undefined, (x) => x.status === 'waiting' && !takenBy(x, user)),
    release: (t: any) => change(t.id, { taking: null }),
    async sendBack(t: any, why: string) { return change(t.id, { status: 'returned', taking: null, returnedBy: user.name, returnedWhy: why }, ['Sent back by the cashier', why || 'no reason given']); },
    sendAgain: (t: any) => change(t.id, { status: 'waiting', taking: null, sentAt: t.sentAt, expiresAt: new Date(Date.now() + deskHours(db.settings) * 36e5).toISOString() }, ['Sent to cashier again', fmt(t.total)]),
    /** taken off the desk: to change it at the till, or because the customer left */
    async remove(t: any, reopened: boolean) {
      return save((d) => {
        const x = d.drafts.find((y: any) => y.id === t.id);
        if (!x || paidAlready(d, t.id)) throw new Error('this token has just been paid');
        if (takenBy(x, user)) throw new Error(`${takenBy(x, user)} is taking the payment now`);
        del(d, 'drafts', t.id);
        audit(d, user, reopened ? 'Token taken back' : 'Token cancelled', `Token ${t.token}: ${fmt(t.total)}, sent by ${t.userName}`, branchId);
      });
    },
    async handOver({ token: t, sale }: any) {
      if (!(await ask({ title: `Hand over ${t.token}?`, message: `${sale.items.map((i: any) => `${i.qty} × ${i.name}`).join('\n')}\n\nPaid ${fmt(sale.total)} · ${sale.number} · taken by ${sale.cashier}`, confirmText: 'Medicine handed over' }))) return false;
      return save((d) => {
        const x = d.drafts.find((y: any) => y.id === t.id);
        const { gone, ...rest } = t; void gone;
        put(d, 'drafts', { ...(x || { ...rest, kind: 'desk', data: null }), status: 'handed', taking: null, handedBy: user.name, handedById: user.id, handedAt: now(), saleId: sale.id, saleNumber: sale.number });
        audit(d, user, 'Medicine handed over', `${sale.number}, token ${t.token}: paid to ${sale.cashier}`, branchId);
      });
    },
  };
}
