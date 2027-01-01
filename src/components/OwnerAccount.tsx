// Owner console: signing in and the owner's account (split out, 2026-12; code unchanged)
import { useState, useRef, useEffect } from 'react';
import { ownerAuthConfig, ownerCode, ownerGoogleLogin, ownerLogin } from '../cloud.ts';
import { Qr } from '../qr.tsx';
import { Logo } from '../logo.tsx';
import { Crown, LockKeyhole, Mail, ShieldCheck } from 'lucide-react';
import { Github } from '../pages/OwnerConsole.tsx';
import { PasswordInput } from '../password.tsx';
import { toast } from '../feedback.tsx';
import { Modal } from '../ui.tsx';


/** Owner sign-in: own password (or the master key), Google, GitHub */
export function OwnerSignIn({ url, onSignedIn }: any) {
  const [cfg, setCfg] = useState<any>(null);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<any>('');
  const googleRef = useRef<any>(null);

  useEffect(() => {
    // Back from "Sign in with GitHub": #/owner?ot=<session> or ?oerr=<message>
    const q = new URLSearchParams(location.hash.split('?')[1] || '');
    if (q.get('ot') || q.get('oerr')) history.replaceState(null, '', location.pathname + '#/owner');
    if (q.get('ot')) { onSignedIn(q.get('ot')); return; }
    if (q.get('oerr')) setError(q.get('oerr'));
    ownerAuthConfig(url).then(setCfg).catch((e) => setError(e.message));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // "Sign in with Google" button (Google Identity Services)
  useEffect(() => {
    if (!cfg?.google || !googleRef.current) return;
    const render = () => {
      window.google.accounts.id.initialize({ client_id: cfg.google.clientId, callback: async ({ credential }: any) => {
        setBusy(true); setError('');
        try { const j = await ownerGoogleLogin(url, credential); onSignedIn(j.token); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
      } });
      // as wide as the card allows (Google draws it at a fixed width: 300 px ran 38 px off a 360 px phone)
      window.google.accounts.id.renderButton(googleRef.current, { theme: 'filled_blue', size: 'large', text: 'continue_with', width: Math.max(200, Math.min(300, googleRef.current.clientWidth || 300)) });
    };
    if (window.google?.accounts?.id) { render(); return; }
    const sc = document.createElement('script');
    sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true; sc.onload = render;
    sc.onerror = () => setError('Could not load Google sign-in. Check the internet connection.');
    document.head.appendChild(sc);
  }, [cfg]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e: any) => {
    e.preventDefault(); setBusy(true); setError('');
    try { const j = await ownerLogin(url, pw); onSignedIn(j.token, j.mustSetPassword); } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  };
  return (
    <div className="auth-bg owner-login">
      <div className="auth-side span-all">
        <form className="auth-card" onSubmit={submit}>
          <div className="brand big"><Logo size={40} /> RxPOS</div>
          <p className="muted center"><Crown size={14} /> Owner console: create and manage the pharmacies using RxPOS</p>
          <label className="field"><span>{cfg?.password ? 'Owner password' : 'Owner key'}</span>
            <PasswordInput autoFocus autoComplete="current-password" value={pw} onChange={(e: any) => setPw(e.target.value)} required /></label>
          {error && <div className="error">{error}</div>}
          <button data-act="go" className="btn primary block" disabled={busy}><LockKeyhole size={16} />{busy ? 'Checking…' : 'Sign in'}</button>
          {(cfg?.google || cfg?.github) && <div className="or-line"><span>or</span></div>}
          {cfg?.google && <div className="google-btn" ref={googleRef} />}
          {cfg?.github && <a data-act="go" className="btn ghost block" href={url + '/api/owner-auth/github/start'}><Github size={16} />Continue with GitHub</a>}
          <details className="muted small"><summary>Forgot the password?</summary>
            <p>{cfg?.google || cfg?.github ? 'Sign in with your linked Google or GitHub account above, then set a new password in Owner account. ' : ''}
              You can always sign in with the master key saved in <b>Documents\RxPOS-Data\RxPOS-OWNER-KEY.txt</b> on the setup PC (paste it in the box above).</p></details>
          <a className="muted small center" href="#/">← Back to RxPOS</a>
        </form>
      </div>
    </div>
  );
}


/** The second step: the 6-digit code from the owner's phone, or one of the recovery codes */
export function OwnerCodeStep({ url, half, onSignedIn, onCancel }: any) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: any) => {
    e.preventDefault(); setBusy(true); setError('');
    try { const j = await ownerCode(url, half, code); onSignedIn(j.token); }
    catch (err: any) { if (/took too long/.test(err.message)) { toast(err.message, 'error'); onCancel(); return; } setError(err.message); setCode(''); } finally { setBusy(false); }
  };
  return (
    <div className="auth-bg owner-login"><div className="auth-side span-all">
      <form className="auth-card" onSubmit={submit}>
        <div className="brand big"><Logo size={40} /> RxPOS</div>
        <p className="muted center"><ShieldCheck size={14} /> Type the code from the authenticator app on your phone</p>
        <label className="field"><span>6-digit code, or a recovery code</span><input className="otp-input" autoFocus required autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 12))} /></label>
        {error && <div className="error">{error}</div>}
        <button data-act="go" className="btn primary block" disabled={busy || code.replace(/[^A-Z0-9]/g, '').length < 6}><LockKeyhole size={16} />{busy ? 'Checking…' : 'Continue'}</button>
        <details className="muted small"><summary>Lost the phone?</summary><p>Use one of the ten recovery codes, or go back and sign in with the master key. Then switch two-step sign-in off in Owner account.</p></details>
        <button data-act="plain" type="button" className="btn ghost block" onClick={onCancel}>Back</button>
      </form>
    </div></div>
  );
}

/** Switching two-step sign-in on and off, in Owner account */
function OwnerTwoStep({ api, a, onChanged }: any) {
  const [setup, setSetup] = useState<any>(null);
  const [codes, setCodes] = useState<any>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const master = a.via === 'master key';
  const go = async (body: any, then: (j: any) => void) => { setBusy(true); try { then(await api('/account/two-step', body)); setCode(''); } catch (e: any) { toast(e.message, 'error'); } finally { setBusy(false); } };
  const box = <label className="field"><span>Code from the app</span><input className="otp-input" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 12))} /></label>;
  const need = code.length < 6;
  return (
    <section className="stack">
      <h3><ShieldCheck size={17} />Two-step sign-in {a.twoStep ? <span className="badge ok">on</span> : <span className="badge">off</span>}</h3>
      {codes ? <>
        <p className="notice">It is on. Write these recovery codes down or print them: each signs you in once if you lose your phone. They are not shown again.</p>
        <pre className="keybox lead-center" aria-label="Recovery codes">{codes.join('\n')}</pre>
        <div className="form-actions"><button data-act="page" type="button" className="btn primary" onClick={() => { setCodes(null); onChanged(); }}>I have kept them</button></div>
      </> : !a.twoStep && !setup ? <>
        <p className="muted small">After your password (or Google or GitHub), the console also asks for a 6-digit code from an app on your phone, such as Google Authenticator. Someone who learns your password still can&apos;t get in. The master key never asks for a code.</p>
        <div className="form-actions"><button data-act="change" type="button" className="btn primary" disabled={busy} onClick={() => go({ start: true }, setSetup)}>Set it up</button></div>
      </> : !a.twoStep ? <form className="stack" onSubmit={(e) => { e.preventDefault(); go({ enable: code }, (j) => { setSetup(null); setCodes(j.recovery); }); }}>
        <p className="small">1. In the authenticator app, add an account and scan this:</p>
        <div className="qr-wrap"><Qr text={setup.uri} label="QR code to scan with the authenticator app" /></div>
        <p className="small muted center">Or type this key: <code className="key">{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</code></p>
        <p className="small">2. Type the 6-digit code it shows:</p>
        {box}
        <div className="form-actions"><button data-act="plain" type="button" className="btn ghost" onClick={() => setSetup(null)}>Cancel</button><button data-act="change" className="btn primary" disabled={busy || need}>Switch on</button></div>
      </form> : <>
        <p className="muted small">{a.codesLeft} recovery {a.codesLeft === 1 ? 'code' : 'codes'} left. {master ? 'You signed in with the master key, so no code is asked here.' : 'To change it, type a code from the app first.'}</p>
        {!master && box}
        <div className="form-actions"><button data-act="change" type="button" className="btn ghost" disabled={busy || (!master && need)} onClick={() => go({ recovery: code || 'new' }, (j) => setCodes(j.recovery))}>New recovery codes</button>
          <button data-act="stop" type="button" className="btn danger" disabled={busy || (!master && need)} onClick={() => go({ disable: code || 'off' }, () => { toast('Two-step sign-in is off', 'info'); onChanged(); })}>Switch off</button></div>
      </>}
    </section>
  );
}


/** The support phone, email and hours every pharmacy sees in Get help and in renewal reminders (worker/plans.ts) */
export function SupportDetails({ api, onClose }: any) {
  const [s, setS] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api('/support').then((j: any) => setS(j.support)).catch((e: any) => toast(e.message, 'error')); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async (e: any) => { e.preventDefault(); setBusy(true); try { const j = await api('/support', s); setS(j.support); toast('Support details saved. Every pharmacy sees them in Get help.'); onClose(); } catch (err: any) { toast(err.message, 'error'); } finally { setBusy(false); } };
  return (
    <Modal title="Support details" onClose={onClose}>
      {!s ? <div className="skeleton" /> : (
        <form onSubmit={save}>
          <p className="muted small">Shown to every pharmacy in Get help (WhatsApp, call, email) and in renewal reminders. Anyone can read them, so add only what you would print on a card.</p>
          <div className="form-grid">
            <label className="field"><span>Phone and WhatsApp</span><input type="tel" value={s.phone} onChange={(e) => setS({ ...s, phone: e.target.value })} placeholder="+256 7XX XXX XXX" /></label>
            <label className="field"><span>Email</span><input type="email" value={s.email} onChange={(e) => setS({ ...s, email: e.target.value })} /></label>
            <label className="field full"><span>Opening hours</span><input value={s.hours} onChange={(e) => setS({ ...s, hours: e.target.value })} placeholder="Mon to Sat, 8 am to 8 pm" /></label>
            <label className="field check full"><input type="checkbox" checked={s.remote !== false} onChange={(e) => setS({ ...s, remote: e.target.checked })} /><span>Show how to let support see the screen (AnyDesk)</span></label>
          </div>
          <div className="form-actions"><button data-act="plain" type="button" className="btn ghost" onClick={onClose}>Cancel</button><button data-act="go" className="btn primary" disabled={busy}>Save</button></div>
        </form>
      )}
    </Modal>
  );
}


export function OwnerAccount({ api, onClose }: any) {
  const [a, setA] = useState<any>(null);
  const [pw, setPw] = useState({ current: '', password: '', confirm: '' });
  const [links, setLinks] = useState<any>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api('/account').then((j: any) => { setA(j); setLinks({ email: j.email, googleEmail: j.googleEmail, googleClientId: j.googleClientId, githubLogin: j.githubLogin, githubClientId: j.githubClientId, githubClientSecret: '' }); })
      .catch((e: any) => toast(e.message, 'error'));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async (body: any, ok: any) => { setBusy(true); try { const j = await api('/account', body); setA(j); toast(ok); return true; } catch (e: any) { toast(e.message, 'error'); return false; } finally { setBusy(false); } };
  const copy = (t: any) => navigator.clipboard?.writeText(t).then(() => toast('Copied'), () => {});
  if (!a) return <Modal title="Owner account" onClose={onClose}><div className="skeleton" /></Modal>;
  const f = (k: any, lbl: any, extra: Record<string, any> = {}) => <label className="field"><span>{lbl}</span><input value={links[k] ?? ''} onChange={(e) => setLinks({ ...links, [k]: e.target.value })} autoComplete="off" {...extra} /></label>;
  return (
    <Modal title="Owner account" onClose={onClose} wide><div className="owner-account">
      <form className="stack" onSubmit={(e) => { e.preventDefault(); save({ email: links.email || '' }, links.email ? 'Owner email saved: sign in on the main page with it and your owner password' : 'Owner email removed'); }}>
        <h3><Mail size={17} />Owner email {a.email ? <span className="badge ok">on</span> : <span className="badge">off</span>}</h3>
        <p className="muted small">With this email and your owner password you can sign in on the main page ({location.host}) and go straight to managing your pharmacies. If you also work at a pharmacy with the same email, your password decides where you go (or you choose when they are the same).</p>
        <div className="form-grid">{f('email', 'Owner email', { type: 'email', placeholder: 'you@gmail.com' })}</div>
        <div className="form-actions"><button data-act="go" className="btn primary" disabled={busy}>Save email</button></div>
      </form>

      <form className="stack" onSubmit={async (e) => {
        e.preventDefault();
        if (pw.password !== pw.confirm) { toast('The two new passwords do not match', 'error'); return; }
        if (await save({ password: pw.password, current: pw.current }, 'Owner password saved. Use it to sign in from now on.')) setPw({ current: '', password: '', confirm: '' });
      }}>
        <h3><LockKeyhole size={17} />{a.hasPassword ? 'Change your owner password' : 'Set your own owner password'}</h3>
        <div className="form-grid">
          {a.hasPassword && <label className="field"><span>Current password</span><PasswordInput autoComplete="current-password" value={pw.current} onChange={(e: any) => setPw({ ...pw, current: e.target.value })} required /></label>}
          <label className="field"><span>New password (10+ characters)</span><PasswordInput autoComplete="new-password" minLength={10} value={pw.password} onChange={(e: any) => setPw({ ...pw, password: e.target.value })} required /></label>
          <label className="field"><span>Type it again</span><PasswordInput autoComplete="new-password" minLength={10} value={pw.confirm} onChange={(e: any) => setPw({ ...pw, confirm: e.target.value })} required /></label>
        </div>
        <div className="form-actions"><button data-act="go" className="btn primary" disabled={busy}>Save password</button></div>
      </form>

      <OwnerTwoStep api={api} a={a} onChanged={() => api('/account').then(setA).catch(() => {})} />

      <form className="stack" onSubmit={(e) => { e.preventDefault(); save({ googleEmail: links.googleEmail, googleClientId: links.googleClientId }, 'Google sign-in saved'); }}>
        <h3><Mail size={17} />Sign in with Google (Gmail) {a.googleEmail && a.googleClientId ? <span className="badge ok">on</span> : <span className="badge">off</span>}</h3>
        <div className="form-grid">
          {f('googleEmail', 'Your Gmail / Google account', { type: 'email', placeholder: 'you@gmail.com' })}
          {f('googleClientId', 'Google OAuth client ID', { placeholder: '…apps.googleusercontent.com' })}
        </div>
        <details className="muted small"><summary>How to get the Google client ID (free, once)</summary>
          <ol><li>Open <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer">Google Cloud console → APIs & Services → Credentials</a> (sign in with your Google account; create a project named RxPOS if asked).</li>
            <li>OAuth consent screen: External, app name RxPOS, your email. Add yourself as a test user (or publish the app).</li>
            <li>Create credentials → OAuth client ID → Web application. Authorised JavaScript origins: <code>{a.origin}</code> <button type="button" className="link-btn" onClick={() => copy(a.origin)}>copy</button></li>
            <li>Copy the Client ID into the box above and save.</li></ol></details>
        <div className="form-actions"><button data-act="go" className="btn primary" disabled={busy}>Save Google sign-in</button></div>
      </form>

      <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        const body: Record<string, any> = { githubLogin: links.githubLogin, githubClientId: links.githubClientId };
        if (links.githubClientSecret) body.githubClientSecret = links.githubClientSecret;
        save(body, 'GitHub sign-in saved').then((ok) => ok && setLinks((l: any) => ({ ...l, githubClientSecret: '' })));
      }}>
        <h3><Github size={17} />Sign in with GitHub {a.githubLogin && a.githubClientId && a.githubSecretSet ? <span className="badge ok">on</span> : <span className="badge">off</span>}</h3>
        <div className="form-grid">
          {f('githubLogin', 'Your GitHub username', { placeholder: 'e.g. DeeJayKyle' })}
          {f('githubClientId', 'GitHub OAuth app client ID')}
          {f('githubClientSecret', a.githubSecretSet ? 'Client secret (saved; type to replace)' : 'GitHub OAuth app client secret', { type: 'password' })}
        </div>
        <details className="muted small"><summary>How to create the GitHub OAuth app (free, once)</summary>
          <ol><li>Open <a href="https://github.com/settings/developers" target="_blank" rel="noreferrer">GitHub → Settings → Developer settings → OAuth Apps</a> → New OAuth App.</li>
            <li>Name RxPOS, Homepage URL <code>{a.origin}</code>, Authorization callback URL <code>{a.githubCallback}</code> <button type="button" className="link-btn" onClick={() => copy(a.githubCallback)}>copy</button></li>
            <li>Register, copy the Client ID, then Generate a new client secret and paste both above.</li></ol></details>
        <div className="form-actions"><button data-act="go" className="btn primary" disabled={busy}>Save GitHub sign-in</button></div>
      </form>
      <p className="muted small">The master key in <b>RxPOS-OWNER-KEY.txt</b> always works as an emergency key. Keep that file somewhere safe.</p>
    </div></Modal>
  );
}
