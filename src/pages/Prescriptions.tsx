import { Repeat } from 'lucide-react';
import { CrudPage } from '../ui.tsx';
import { canRecordRefill } from '../rxrules.ts';
import { useStore, today, audit } from '../store.tsx';
import { toast, ask } from '../feedback.tsx';
import { showDate, friendlyWord } from '../showdate.ts';

const addDays = (date: any, n: any) => new Date(new Date(date).getTime() + n * 864e5).toISOString().slice(0, 10);

/** Prescriptions with refills: how many refills are allowed, each refill logged with its date, and the next due date for reminders. */
export default function Prescriptions() {
  const { db, upsert, update, user, branchId } = useStore();
  const statusClass: Record<string, any> = { Pending: 'warn', Dispensed: 'ok', Cancelled: 'danger', Completed: '' };
  const nextDue = (r: any) => (r.refillDays && r.status === 'Dispensed' ? addDays(r.dispensedOn || r.date, Number(r.refillDays)) : null);

  const refill = async (r: any) => {
    const used = Number(r.refillsUsed || 0), allowed = Number(r.refillsAllowed || 0);
    if (!canRecordRefill(r)) return toast(allowed ? 'All refills on this prescription have been used. A new prescription is needed.' : 'This prescription allows no refills. A new prescription is needed.', 'warn');
    if (!(await ask({ title: `Record refill ${used + 1}${allowed ? ` of ${allowed}` : ''}?`, message: 'Dispense the medicines at the POS as usual; this logs the refill and sets the next reminder date.', confirmText: 'Record refill' }))) return;
    const next = { ...r, refillsUsed: used + 1, refillDates: [...(r.refillDates || []), today()], dispensedOn: today(), status: allowed && used + 1 >= allowed ? 'Completed' : 'Dispensed' };
    update((d: any) => {
      const i = d.prescriptions.findIndex((x: any) => x.id === r.id);
      if (i >= 0) d.prescriptions[i] = { ...next, updatedAt: new Date().toISOString() };
      audit(d, user, 'Prescription refilled', `${db.customers.find((c: any) => c.id === r.customerId)?.name || ''}: refill ${used + 1}${allowed ? '/' + allowed : ''}`, branchId);
    });
    toast('Refill recorded');
  };

  return (
    <CrudPage
      title="Prescriptions & Refills"
      singular="Prescription"
      table="prescriptions"
      subtitle="Record prescriptions, dispense them and track refills. Due refills appear in Reminders."
      blank={{ date: today(), status: 'Pending', refillsAllowed: 0, refillsUsed: 0 }}
      fields={[
        { key: 'customerId', label: 'Patient', type: 'select', required: true, options: db.customers.filter((c: any) => c.id !== 'walk-in').map((c: any) => ({ value: c.id, label: c.name + (c.phone ? ' · ' + c.phone : '') })) },
        { key: 'date', label: 'Date issued', type: 'date' },
        { key: 'doctor', label: 'Prescriber', required: true },
        { key: 'doctorReg', label: 'Prescriber’s registration number' },
        { key: 'facility', label: 'Hospital / clinic' },
        { key: 'diagnosis', label: 'Diagnosis' },
        { key: 'status', label: 'Status', type: 'select', options: ['Pending', 'Dispensed', 'Completed', 'Cancelled'] },
        { key: 'refillsAllowed', label: 'Refills allowed (0 = none)', type: 'number' },
        { key: 'refillDays', label: 'Refill every (days)', type: 'number', placeholder: 'e.g. 30' },
        { key: 'medications', label: 'Medications, dose & directions', type: 'textarea', full: true, required: true },
        { key: 'notes', label: 'Pharmacist notes / counselling', type: 'textarea', full: true },
      ]}
      columns={[
        { label: 'Date', key: 'date', render: (r: any) => friendlyWord(r.date) || showDate(r.date) },
        { label: 'Patient', sortBy: (r: any) => db.customers.find((c: any) => c.id === r.customerId)?.name, render: (r: any) => db.customers.find((c: any) => c.id === r.customerId)?.name || '—' },
        { label: 'Prescriber', key: 'doctor', render: (r: any) => <>{r.doctor || '—'}{r.doctorReg && <small className="muted"> · {r.doctorReg}</small>}</> },
        { label: 'Medications', sortBy: (r: any) => r.medications, render: (r: any) => <span className="clip">{r.medications}</span> },
        { label: 'Status', sortBy: (r: any) => r.status, render: (r: any) => <span className={'badge ' + (statusClass[r.status] ?? '')}>{r.status}</span> },
        { label: 'Refills', render: (r: any) => (Number(r.refillsAllowed) ? `${r.refillsUsed || 0} / ${r.refillsAllowed}` : r.refillsUsed ? `${r.refillsUsed}` : '—') },
        { label: 'Next due', sortBy: (r: any) => nextDue(r), render: (r: any) => { const n = nextDue(r); return n && canRecordRefill(r) ? <span className={'badge ' + (n < today() ? 'danger' : n <= addDays(today(), 7) ? 'warn' : '')}>{showDate(n)}{n < today() ? ' · overdue' : n === today() ? ' · today' : ''}</span> : '—'; } },
      ]}
      extraActions={(r: any) => (
        <>
          {r.status === 'Pending' && <button data-act="go" className="btn sm primary" onClick={() => upsert('prescriptions', { ...r, status: 'Dispensed', dispensedOn: today() })}>Dispense</button>}
          {r.status === 'Dispensed' && <button data-act="go" className="btn sm ghost" onClick={() => refill(r)}><Repeat size={14} />Refill</button>}
        </>
      )}
    />
  );
}
