import { Phone, MessageCircle, Users } from 'lucide-react';
import { sameName, samePhone } from '../entrychecks.ts';
import { useMemo, useState } from 'react';
import { MergeCustomers } from '../components/MergeCustomers.tsx';
import { duplicateClients } from '../custmerge.ts';
import { toast } from '../feedback.tsx';
import { useOlderTotals } from '../components/OlderTotals.tsx';
import { CrudPage } from '../ui.tsx';
import { HELP } from '../forms.tsx';
import { whatsappLink } from '../cloud.ts';
import { CallMenu } from '../calls.tsx';
import { useStore, customerBalance, supplierBalance, normalizePhone } from '../store.tsx';

const initials = (n = '') => n.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?';

export function Customers() {
  const { db, fmt, can } = useStore();
  // 1.56: the same person saved twice (src/custmerge.ts); managers merge, after seeing both records
  const [merging, setMerging] = useState<any>(null); // null | { picked?, clear? }
  const twice = useMemo(() => (can('approve') ? duplicateClients(db.customers).length : 0), [db.customers, can]);
  const older = useOlderTotals(['sales'], 'Total bought counts sales');
  // one pass over the sales, not one per client and heading click
  const totals = useMemo(() => { const m = new Map<any, number>(); for (const s of older.db.sales) if (s.status !== 'refunded') m.set(s.customerId, (m.get(s.customerId) || 0) + (Number(s.total) || 0)); return m; }, [older.db.sales]);
  const spent = (id: any) => totals.get(id) || 0;
  return (
    <>
    {merging && <MergeCustomers picked={merging.picked} onClose={(ok: any) => { if (ok) merging.clear?.(); setMerging(null); }} />}
    <CrudPage
      headExtra={can('approve') && (twice > 0 || db._merged?.length > 0) && <button type="button" data-act="view" className="btn ghost" onClick={() => setMerging({})}><Users size={16} />Saved twice?{twice > 0 && <span className="badge warn">{twice}</span>}</button>}
      bulk={(rows: any[]) => (can('approve') && rows.length > 1 ? [{ label: 'Merge…', Icon: Users, run: (rs: any[], clear: any) => (rs.length > 4 ? toast('Merge up to 4 at a time', 'warn') : setMerging({ picked: rs, clear })) }] : [])}
      title="Customers" subtitle={older.note} table="customers" canDelete={false} sideDetails
      // 1.16.0 (the owner's clean-up): the till's Walk-in Customer is not a client, so it is not in the list
      filter={(c: any) => c.id !== 'walk-in'}
      emptyText="No clients yet. Add a client to keep their phone, allergies and what they owe; the till finds them by name or phone."
      // UI batch 3, C10: phones: swipe a client for Call or WhatsApp
      swipeActions={(c: any) => (c.phone ? [{ label: 'Call', Icon: Phone, href: 'tel:' + String(c.phone).replace(/[^\d+]/g, '') }, { label: 'WhatsApp', Icon: MessageCircle, href: whatsappLink(normalizePhone(c.phone) || c.phone, '') }] : [])}
      fields={[
        { key: 'name', label: 'Full name / company', required: true },
        { key: 'phone', label: 'Phone', type: 'phone', look: (v: any, r: any) => samePhone(v, r.id, db.customers) },
        { key: 'email', label: 'Email', type: 'email' },
        { key: 'address', label: 'Address' },
        { key: 'dob', label: 'Date of birth', type: 'date', validate: (v: any) => (v && v > new Date().toISOString().slice(0, 10) ? 'A date of birth can’t be in the future' : '') },
        { key: 'type', label: 'Type', type: 'select', options: ['Retail', 'Wholesale', 'Clinic / Hospital', 'Insurance'] },
        { key: 'insurance', label: 'Insurance / HMO' },
        { key: 'insuranceNo', label: 'Policy number' },
        { key: 'creditLimit', label: 'Credit limit', type: 'money', help: HELP.credit },
        { key: 'offers', label: 'Offers and news by message', type: 'select', options: ['Agreed', 'Does not want them'], help: 'Ask the client first. Messages & SMS leaves out anyone who does not want them; refill and payment reminders are not affected.' },
        { key: 'allergies', label: 'Allergies', type: 'textarea', full: true },
        { key: 'notes', label: 'Notes', type: 'textarea', full: true },
      ]}
      board={{ groups: [['Retail', 'Retail'], ['Wholesale', 'Wholesale'], ['Clinic / Hospital', 'Clinic / Hospital'], ['Insurance', 'Insurance'], ['', 'No type set']], of: (c: any) => (['Retail', 'Wholesale', 'Clinic / Hospital', 'Insurance'].includes(c.type) ? c.type : '') }}
      card={(c: any) => ({ title: c.name, sub: [c.phone, c.insurance].filter(Boolean).join(' · '), art: <span className="dv-initials">{initials(c.name)}</span>,
        chips: [c.type && [c.type], c.allergies && ['Allergies: ' + c.allergies, 'danger'], c.creditLimit > 0 && ['Credit ' + fmt(c.creditLimit)]].filter(Boolean) })}
      columns={[
        { label: 'Name', key: 'name' },
        { label: 'Phone', sortBy: (c: any) => c.phone, render: (c: any) => (c.phone ? <span className="row gap">{c.phone}<CallMenu compact person={c} /></span> : '—') },
        { label: 'Type', key: 'type' },
        { label: 'Allergies', sortBy: (c: any) => c.allergies, render: (c: any) => (c.allergies ? <span className="text-danger">{c.allergies}</span> : '—') },
        { label: 'Total bought', num: true, sortBy: (c: any) => spent(c.id), render: (c: any) => fmt(spent(c.id)) },
        { label: 'Owes', num: true, sortBy: (c: any) => customerBalance(db, c.id), render: (c: any) => { const b = customerBalance(db, c.id); return b > 0 ? <span className="text-warn">{fmt(b)}</span> : '—'; } },
      ]}
    />
    </>
  );
}

export function Suppliers() {
  const { db, fmt } = useStore();
  const older = useOlderTotals(['purchases'], 'Total purchased counts deliveries');
  const totals = useMemo(() => { const m = new Map<any, number>(); for (const p of older.db.purchases) m.set(p.supplierId, (m.get(p.supplierId) || 0) + (Number(p.total) || 0)); return m; }, [older.db.purchases]);
  const purchased = (id: any) => totals.get(id) || 0;
  return (
    <CrudPage
      title="Suppliers" subtitle={older.note} table="suppliers" canDelete={false}
      fields={[
        { key: 'name', label: 'Company name', required: true, look: (v: any, r: any) => sameName(v, r.id, db.suppliers, 'A supplier called') },
        { key: 'contact', label: 'Contact person' },
        { key: 'phone', label: 'Phone', type: 'phone', look: (v: any, r: any) => samePhone(v, r.id, db.suppliers) },
        { key: 'email', label: 'Email', type: 'email' },
        { key: 'tin', label: 'TIN / tax number' },
        { key: 'address', label: 'Address', type: 'textarea', full: true },
      ]}
      card={(x: any) => ({ title: x.name, sub: [x.contact, x.phone].filter(Boolean).join(' · '), art: <span className="dv-initials">{initials(x.name)}</span>, chips: [x.tin && ['TIN ' + x.tin]].filter(Boolean) })}
      columns={[
        { label: 'Company', key: 'name' },
        { label: 'Contact', key: 'contact' },
        { label: 'Phone', sortBy: (s: any) => s.phone, render: (s: any) => (s.phone ? <span className="row gap">{s.phone}<CallMenu compact person={s} /></span> : '—') },
        { label: 'Total purchased', num: true, sortBy: (s: any) => purchased(s.id), render: (s: any) => fmt(purchased(s.id)) },
        { label: 'We owe', num: true, sortBy: (s: any) => supplierBalance(db, s.id), render: (s: any) => { const b = supplierBalance(db, s.id); return b > 0 ? <span className="text-warn">{fmt(b)}</span> : '—'; } },
      ]}
    />
  );
}
