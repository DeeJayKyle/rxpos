// "Start 14-day free trial": the pharmacy's name and who asks, then the code sent to that email and a password
// (worker/trial.ts). Everything goes to the RxPOS cloud on this same address (/api/…); the website keeps none of it.
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { WHATSAPP } from '../data/site';

const FIELDS = [
  ['pharmacy', 'Pharmacy name', 'text', 'organization', 'City Care Pharmacy, Ntinda'],
  ['name', 'Your name', 'text', 'name', ''],
  ['phone', 'Phone', 'tel', 'tel', '0772 123456'],
  ['email', 'Email', 'email', 'email', 'you@example.com'],
] as const;
const input = 'mt-1.5 min-h-12 w-full rounded-xl border border-white/15 bg-ink-950/70 px-4 text-base text-snow placeholder:text-haze focus-visible:border-teal-300';

export default function TrialForm({ signIn }: { signIn: string }) {
  const [f, setF] = useState({ pharmacy: '', name: '', phone: '', email: '', website: '', code: '', password: '' });
  const [step, setStep] = useState<'ask' | 'code' | 'done'>('ask');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [until, setUntil] = useState('');
  const set = (k: keyof typeof f) => (e: ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const post = async (path: string, body: object) => {
    const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => { throw new Error('No connection just now. Please check your internet and try again.'); });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'That did not work just now. Please try again, or message us on WhatsApp.');
    return j;
  };
  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    setBusy(true); setError('');
    const { code, password, ...ask } = f;
    try {
      if (step === 'ask' || !e) { await post('/api/trial/start', ask); setStep('code'); } else {
        const j = await post('/api/trial/confirm', { ...ask, code, password });
        setUntil(j.paidUntil || ''); setStep('done');
      }
    } catch (x) { setError((x as Error).message); }
    setBusy(false);
  };
  if (step === 'done') return (
    <div role="status">
      <h3 className="text-2xl font-bold">{f.pharmacy} is ready.</h3>
      <p className="mt-3 text-mist">Sign in with {f.email} and the password you chose.{until ? ` Your free trial runs until ${until}.` : ''} Nothing is locked or deleted when it ends.</p>
      <a href={signIn} className="btn btn-primary mt-6 w-full">Sign in and start</a>
    </div>
  );
  return (
    <form onSubmit={send}>
      {step === 'ask' ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {FIELDS.map(([k, label, type, auto, hint]) => (
            <label key={k} className="block text-sm font-semibold">{label}
              <input className={input} type={type} autoComplete={auto} placeholder={hint} value={f[k]} onChange={set(k)} required maxLength={120} />
            </label>
          ))}
          {/* for robots only: people never see it */}
          <label className="hidden" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" value={f.website} onChange={set('website')} /></label>
        </div>
      ) : (
        <div className="grid gap-4">
          <p className="text-mist">We sent a 6-digit code to <b className="text-snow">{f.email}</b>. It works for 15 minutes.</p>
          <label className="block text-sm font-semibold">Code from the email
            <input className={input} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,8}" value={f.code} onChange={set('code')} required />
          </label>
          <label className="block text-sm font-semibold">Choose a password (at least 8 characters)
            <input className={input} type="password" autoComplete="new-password" minLength={8} value={f.password} onChange={set('password')} required />
          </label>
        </div>
      )}
      {error && <p role="alert" className="mt-4 text-amber-400">{error} <a className="underline" href={WHATSAPP} target="_blank" rel="noopener">WhatsApp us</a></p>}
      <button className="btn btn-primary mt-6 w-full" disabled={busy}>{busy ? 'One moment…' : step === 'ask' ? 'Start 14-day free trial' : 'Open my pharmacy'}</button>
      {step === 'code' && <div className="mt-4 flex justify-between text-sm font-semibold text-teal-300">
        <button type="button" onClick={() => { setStep('ask'); setError(''); }}>Change my details</button>
        <button type="button" disabled={busy} onClick={() => send()}>Send the code again</button>
      </div>}
    </form>
  );
}
