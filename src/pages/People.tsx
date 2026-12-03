import { Phone, MessageCircle } from 'lucide-react';
import { CrudPage } from '../ui.tsx';
import { HELP } from '../forms.tsx';
import { whatsappLink } from '../cloud.ts';
import { CallMenu } from '../calls.tsx';
import { useStore, customerBalance, supplierBalance, normalizePhone } from '../store.tsx';

const initials = (n = '') => n.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?';

export function Customers() {
  const { db, fmt } = useStore();
  const spent = (id: any) => db.sales.filter((s: any) => s.customerId === id && s.status !== 'refunded').reduce((a: any, s: any) => a + s.total, 0);
  return (
    <CrudPage
      title="Customers" table="customers" canDelete={false} sideDetails
      // 1.16.0 (the owner's clean-up): the till's Walk-in Customer is not a client, so it is not in the list
      filter={(c: any) => c.id !== 'walk-in'}
      emptyText="No clients yet. Add a client to keep their phone, allergies and what they owe; the till finds them by name or phone."
      // UI batch 3, C10: phones: swipe a client for Call or WhatsApp
      swipeActions={(c: any) => (c.phone ? [{ label: 'Call', Icon: Phone, href: 'tel:' + String(c.phone).replace(/[^\d+]/g, '') }, { label: 'WhatsApp', Icon: MessageCircle, href: whatsappLink(normalizePhone(c.phone) || c.phone, '') }] : [])}
      fields={[
        { key: 'name', label: 'Full name / company', required: true },
        { key: 'phone', label: 'Phone', type: 'phone' },
        { key: 'email', label: 'Email', type: 'email' },
        { key: 'address', label: 'Address' },
        { key: 'dob', label: 'Date of birth', type: 'date', validate: (v: any) => (v && v > new Date().toISOString().slice(0, 10) ? 'A date of birth can’t be in the future' : '') },
        { key: 'type', label: 'Type', type: 'select', options: ['Retail', 'Wholesale', 'Clinic / Hospital', 'Insurance'] },
        { key: 'insurance', label: 'Insurance / HMO' },
        { key: 'insuranceNo', label: 'Policy number' },
        { key: 'creditLimit', label: 'Credit limit', type: 'money', help: HELP.credit },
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
  );
}

export function Suppliers() {
  const { db, fmt } = useStore();
  const purchased = (id: any) => db.purchases.filter((p: any) => p.supplierId === id).reduce((a: any, p: any) => a + p.total, 0);
  return (
    <CrudPage
      title="Suppliers" table="suppliers" canDelete={false}
      fields={[
        { key: 'name', label: 'Company name', required: true },
        { key: 'contact', label: 'Contact person' },
        { key: 'phone', label: 'Phone', type: 'phone' },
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
