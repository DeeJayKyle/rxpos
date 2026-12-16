// Dashboard cards from RxPos Pro: the staff sales board (gold bar for the day's leader, the day's target),
// who is in today, the alert centre (everything that needs a look, grouped) and the Mobile Money check.
import { useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Trophy, Users, BellRing, Smartphone, ArrowRight, CheckCircle2 } from 'lucide-react';
import { useStore, today } from '../store.tsx';
import { staffBoard, whoIsIn, momoCheck } from '../proinsight.ts';
import { staffColours } from '../prolook.ts';
import { toast } from '../feedback.tsx';
const showTime = (v: any) => { const d = new Date(v); return isNaN(+d) ? '' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };

const initials = (n: string) => String(n || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
export function StaffFace({ name, size = 30 }: any) {
  const { db } = useStore();
  const u = (db.users || []).find((x: any) => x.name === name);
  return u?.photo ? <img className="staff-face" src={u.photo} alt="" width={size} height={size} />
    : <span className="staff-face" style={{ ...staffColours(name), width: size, height: size }} aria-hidden="true">{initials(name)}</span>;
}

export function StaffBoard() {
  const { db, fmt, fmtShort, branchId } = useStore();
  const rows = useMemo(() => staffBoard(db.sales, today(), branchId), [db.sales, branchId]);
  const target = Number(db.settings.salesTarget) || 0;
  const total = rows.reduce((a, r) => a + r.total, 0);
  const hit = target > 0 && total >= target;
  useEffect(() => {
    const k = 'rxpos-target-' + today();
    if (!hit || sessionStorage.getItem(k)) return;
    sessionStorage.setItem(k, '1');
    document.documentElement.classList.add('target-moment'); setTimeout(() => document.documentElement.classList.remove('target-moment'), 2600);
    toast(`Today's target of ${fmt(target)} is reached. Well done, everyone!`, 'success');
  }, [hit, target, fmt]);
  return (
    <div className="card staff-board">
      <div className="card-head"><h3><Trophy size={17} />Sales by staff today</h3>{target > 0 && <small className={hit ? 'text-ok' : 'muted'}>{hit ? <><CheckCircle2 size={14} /> Target reached</> : `${Math.round((total / target) * 100)}% of ${fmtShort(target)}`}</small>}</div>
      {target > 0 && <div className="target-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round((total / target) * 100))}><i style={{ width: `${Math.min(100, (total / target) * 100)}%` }} /></div>}
      {rows.length ? <ul className="board-rows">
        {rows.map((r) => <li key={r.name} className={r.leader ? 'leader' : ''}>
          <StaffFace name={r.name} />
          <span className="grow"><strong>{r.name}</strong><small className="muted"> · {r.n} sale{r.n === 1 ? '' : 's'}</small><span className="board-bar"><i style={{ width: `${Math.max(4, r.share * 100)}%` }} /></span></span>
          <span className="num">{fmt(r.total)}</span>
        </li>)}
      </ul> : <p className="muted">No sales yet today.</p>}
    </div>
  );
}

export function WhoIsIn() {
  const { db, branchId } = useStore();
  const list = useMemo(() => whoIsIn(db.shifts, today(), branchId), [db.shifts, branchId]);
  return (
    <div className="card who-in">
      <div className="card-head"><h3><Users size={17} />Who is in today</h3><Link to="/shifts" className="card-head-link">Shifts <ArrowRight size={14} /></Link></div>
      {list.length ? <ul className="who-rows">{list.map((w) => <li key={w.name} className={w.in ? 'in' : 'out'}>
        <span className="who-face"><StaffFace name={w.name} size={34} /><i className="who-dot" /></span>
        <span><strong>{w.name}</strong><small className="muted">{w.in ? `In since ${showTime(w.since)}` : `Left at ${showTime(w.left)}`}</small></span>
      </li>)}</ul> : <p className="muted">Nobody has started a shift today.</p>}
    </div>
  );
}

/** items: [label, count, to, tone, state?] — only those with a count show */
export function AlertCentre({ items }: any) {
  const shown = items.filter((x: any) => x && x[1] > 0);
  return (
    <div className="card alert-centre">
      <div className="card-head"><h3><BellRing size={17} />Needs a look{shown.length > 0 && <span className="badge warn">{shown.reduce((a: any, x: any) => a + x[1], 0)}</span>}</h3></div>
      {shown.length ? <ul className="alert-rows">{shown.map(([label, n, to, tone, state]: any) => <li key={label}>
        <Link to={to} state={state}><span className={'alert-n ' + (tone || 'warn')}>{n}</span><span className="grow">{label}</span><ArrowRight size={14} /></Link>
      </li>)}</ul> : <p className="muted"><CheckCircle2 size={15} /> All clear. Nothing needs a look right now.</p>}
    </div>
  );
}

export function MomoMatch() {
  const { db, fmt } = useStore();
  const m = useMemo(() => momoCheck(db.sales, today()), [db.sales]);
  return (
    <div className="card momo-match">
      <div className="card-head"><h3><Smartphone size={17} />Mobile Money today</h3><span className="num">{fmt(m.total)}</span></div>
      {m.n ? <>
        <div className="momo-split">
          <span><i className="pay-dot ok" />{m.confirmed} confirmed by the network</span>
          <span><i className="pay-dot warn" />{m.typed} typed by staff</span>
          <span><i className="pay-dot danger" />{m.noRef} with no reference</span>
        </div>
        {m.toCheck.length > 0 && <p className="muted">Match these against the Mobile Money statement:</p>}
        <ul className="momo-rows">{m.toCheck.slice(0, 6).map((s: any) => <li key={s.id}><Link to="/sales">{s.number || 'Sale'}</Link> · {showTime(s.date)} · {s.cashier} <span className="num">{fmt(s.total)}</span>{s.momo?.txid ? <small className="muted"> · ref {s.momo.txid}</small> : <small className="text-danger"> · no reference</small>}</li>)}</ul>
      </> : <p className="muted">No Mobile Money sales yet today.</p>}
    </div>
  );
}
