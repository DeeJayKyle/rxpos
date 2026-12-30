// Owner console: device versions and errors (split out, 2026-12; code unchanged)
import { useState, useEffect } from 'react';
import { AlertTriangle } from 'lucide-react';
import { showDateTime, showDate } from '../showdate.ts';
import { toast } from '../feedback.tsx';
import AiSystemDoctor from './AiSystemDoctor.tsx';


/** 16 Dec 2026: the tills, across every pharmacy, still on an older build than the newest release (seen in the last 14
 *  days), so a stuck till is found without a phone call. Hidden when every till is up to date. */
export function TillsBehind({ api }: any) {
  const [list, setList] = useState<any>(null);
  const [latest, setLatest] = useState<any>(null);
  useEffect(() => {
    api('/devices').then((r: any) => setList(r.devices || [])).catch(() => setList([]));
    fetch('/version.json').then((r) => (r.ok ? r.json() : null)).then((v) => setLatest(v?.build ? v : null)).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!list || !latest) return null;
  const behind = list.filter((d: any) => Number(d.build) > 0 && Number(d.build) < Number(latest.build));
  if (!behind.length) return <p className="muted small tills-behind-ok">Every till seen in the last 14 days ({list.length}) runs the newest release, {latest.version || latest.label}.</p>;
  return (
    <div className="card table-wrap tills-behind">
      <h3><AlertTriangle size={18} /> {behind.length} {behind.length === 1 ? 'till is' : 'tills are'} on an older version</h3>
      <p className="muted small">The newest release is {latest.version || latest.label}. A till that stays behind for a day may need This device → App version → Repair updates.</p>
      <table>
        <thead><tr><th>Pharmacy</th><th>Device</th><th>Version</th><th>Type</th><th>Last signed in as</th><th>Last synced</th></tr></thead>
        <tbody>
          {behind.map((d: any) => (
            <tr key={d.tenant + d.device}><td>{d.name || d.tenant}</td><td><code>{String(d.device).slice(0, 12)}</code></td><td>{d.version || '—'} <small className="muted">build {d.build}</small></td><td>{d.platform || '—'}</td><td>{d.who || '—'}</td><td>{showDateTime(d.last_at)}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}


/** Stock review (27 Nov 2026): the app version each of this pharmacy's devices last synced with, so the owner sees
 *  whether every till has a release's fixes. Devices on builds before 1.25.0 don't report theirs. */
export function DeviceVersions({ t, api }: any) {
  const [list, setList] = useState<any>(null);
  const [latest, setLatest] = useState<any>(null);
  useEffect(() => {
    api('/tenants/' + t.id + '/devices').then((r: any) => setList(r.devices || [])).catch((e: any) => { toast(e.message, 'error'); setList([]); });
    fetch('/version.json').then((r) => (r.ok ? r.json() : null)).then((v) => setLatest(v?.build ? v : null)).catch(() => {});
  }, [t.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!list) return <div className="card"><div className="skeleton" /></div>;
  const behind = latest ? list.filter((d: any) => Number(d.build) < Number(latest.build)).length : 0;
  return (
    <div className="card table-wrap">
      <p className="muted small">The app version each device had the last time it synced (devices on versions before 1.25.0 don't report it).{latest ? ` The newest release is ${latest.label || latest.version || 'build ' + latest.build}${behind ? `; ${behind} device${behind === 1 ? ' is' : 's are'} on an older one` : '; every device listed has it'}.` : ''}</p>
      <table>
        <thead><tr><th>Device</th><th>Version</th><th>Type</th><th>Last signed in as</th><th>Last synced</th></tr></thead>
        <tbody>
          {list.map((d: any) => (
            <tr key={d.device}>
              <td><code>{String(d.device).slice(0, 12)}</code></td>
              <td>{d.version || '—'} <small className="muted">build {d.build || '—'}</small>{latest && Number(d.build) < Number(latest.build) && <> <span className="badge warn">older</span></>}</td>
              <td>{d.platform || '—'}</td><td>{d.who || '—'}</td><td>{showDateTime(d.last_at)}</td>
            </tr>
          ))}
          {!list.length && <tr><td colSpan={5} className="empty">No device has reported its version yet. Devices report it once they run 1.25.0 or later.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}


/** Errors reported by this pharmacy's devices (src/crash.ts), the same error grouped with how often and where */
export function DeviceErrors({ t, api }: any) {
  const [list, setList] = useState<any>(null);
  const [open, setOpen] = useState<any>(null);
  const load = () => api('/tenants/' + t.id + '/errors').then((r: any) => setList(r.errors || [])).catch((e: any) => { toast(e.message, 'error'); setList([]); });
  useEffect(() => { load(); }, [t.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const clear = async (k?: any) => { await api('/tenants/' + t.id + '/errors', { clear: true, ...(k ? { k } : {}) }); load(); };
  if (!list) return <div className="card"><div className="skeleton" /></div>;
  return (
    <>
    {list.length > 0 && <AiSystemDoctor remote={() => api('/tenants/' + t.id + '/errors', { diagnose: true })} />}
    <div className="card table-wrap">
      <div className="row between gap"><p className="muted small">Errors on this pharmacy's devices, reported privately to the RxPOS cloud (no sales or patient data). The same error is one row.</p>
        {list.length > 0 && <button data-act="plain" className="btn sm ghost" onClick={() => clear()}>Clear all</button>}</div>
      <table>
        <thead><tr><th>Error</th><th>Page</th><th>Device</th><th className="num">Times</th><th>Last seen</th><th aria-label="Actions" /></tr></thead>
        <tbody>
          {list.map((e: any) => (
            <tr key={e.k}>
              <td><strong>{e.message}</strong><br /><small className="muted">{e.kind} · build {e.build || '—'}</small>
                {open === e.k && <pre className="error-stack">{e.stack || 'No stack'}</pre>}</td>
              <td>{e.page}</td><td>{e.platform}</td><td className="num">{e.count}</td>
              <td>{showDateTime(e.last_at)}<br /><small className="muted">first {showDate(e.first_at)}</small></td>
              <td className="actions"><button data-act="view" className="btn sm ghost" onClick={() => setOpen(open === e.k ? null : e.k)}>{open === e.k ? 'Hide' : 'Details'}</button><button data-act="plain" className="btn sm ghost" onClick={() => clear(e.k)}>Fixed</button></td>
            </tr>
          ))}
          {!list.length && <tr><td colSpan={6} className="empty">No errors reported. 🎉</td></tr>}
        </tbody>
      </table>
    </div>
    </>
  );
}
