import { dateLocale } from '../showdate.ts';
import { staffColours } from '../prolook.ts';
import { useEffect, useRef, useState } from 'react';
import { Zap, WifiOff, MonitorSmartphone, ShieldCheck, Mail, Lock, MessageSquareText, MessageCircle, ArrowLeft, ArrowRight, Crown, Building2, LogIn } from 'lucide-react';
import { useStore, verifyPassword, normalizePhone } from '../store.tsx';
import { rememberOffline, verifyOffline, hasOffline, hasPin, verifyPin } from '../offline.ts';
import { rememberStaff, recentStaff, rememberLogin, findLogin, loginOf } from '../offline.ts';
import { Logo, BrandLogo, pharmacyLogo } from '../logo.tsx';
import { toast, ask } from '../feedback.tsx';
import { cloudLogin, cloudUrl, forgotPassword, resetPassword, whatsappLink, pharmacyInfo, googleClient, resetWithGoogle, DEFAULT_CLOUD } from '../cloud.ts';
import { isWeb, isNative, pharmacySlugFromUrl } from '../platform.ts';
import { PasswordInput } from '../password.tsx';
import AppDownloads from '../components/AppDownloads.tsx';

const LAST_EMAIL = 'rxpos-last-email';
const REMEMBER_CHOICE = 'rxpos-remember-choice';
const WEB_OFFLINE = 'No internet connection. The web version of RxPOS works online only and keeps nothing on this computer. Reconnect, or use the Windows or Android app to work offline.';
// This device passed two-step sign-in for this person, so it may sign them in offline
const trustKey = (tenant: any, uid: any) => `rxpos-2fa-ok:${tenant || 'device'}:${uid}`;
const trusted = (tenant: any, uid: any) => { try { return localStorage.getItem(trustKey(tenant, uid)) === '1'; } catch { return false; } };
const networkFailure = (e: any) => e instanceof TypeError || /took too long|No internet|Failed to fetch|NetworkError/i.test(e.message);

/**
 * Sign in. Accounts are created by the RxPOS owner (administrators) and by each pharmacy's administrator (staff).
 * The first sign-in on a device needs the internet and downloads the pharmacy; after that it also works offline.
 */
/** RxPos Pro: the time, big, and the date, on the sign-in box (so a locked till still shows the time) */
function AuthClock({ name }: any) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15_000); return () => clearInterval(t); }, []);
  return (
    <div className="auth-clock" aria-hidden="true">
      <span className="auth-time">{now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
      <span className="auth-date">{now.toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' })}{name ? ' · ' + name : ''}</span>
    </div>
  );
}

export default function Auth() {
  const { db, setUser, syncCfg, linkPharmacy } = useStore();
  const url = cloudUrl();
  const slug = pharmacySlugFromUrl();
  const [pharmacy, setPharmacy] = useState<any>(() => (syncCfg.tenant && (!slug || slug === syncCfg.slug) ? { name: syncCfg.pharmacy || db.settings.name, slug: syncCfg.slug, logo: pharmacyLogo(db) } : null));
  const [form, setForm] = useState(() => ({ email: (() => { try { return localStorage.getItem(LAST_EMAIL) || ''; } catch { return ''; } })(), password: '', code: slug || '', otp: '', newPassword: '' }));
  const [needCode, setNeedCode] = useState(false);
  const [remember, setRemember] = useState(() => { try { return localStorage.getItem(REMEMBER_CHOICE) === '1'; } catch { return false; } });
  const keepChoice = (v: any) => { setRemember(v); try { localStorage.setItem(REMEMBER_CHOICE, v ? '1' : '0'); } catch { /* ignore */ } };
  const [twoStep, setTwoStep] = useState<any>(null); // { tenant } while the authenticator code is asked
  const [totp, setTotp] = useState('');
  const [useRc, setUseRc] = useState(false); // 2026-11 audit: a one-time recovery code instead of the app's code
  const [choices, setChoices] = useState<any>(null); // pharmacies this email + password opens
  const [ownerToken, setOwnerToken] = useState(''); // set when the same email + password is also the RxPOS owner's
  // The owner's email and password open the owner console (web only: it isn't part of the apps)
  const openOwner = (token: any) => {
    if (!isWeb) throw new Error(`That is the RxPOS owner account. Open ${DEFAULT_CLOUD.replace(/^https?:\/\//, '')} in a web browser to manage pharmacies.`);
    try { sessionStorage.setItem('rxpos-owner-key', token); } catch {}
    location.hash = '#/owner';
  };
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState<any>(() => (location.hash.startsWith('#/forgot') ? { stage: 'ask' } : null)); // { stage: 'ask' | 'code', channel, hint }
  const [pinMode, setPinMode] = useState(false); // entering a quick device PIN instead of the password
  const [pin, setPin] = useState('');
  const set = (k: any) => (e: any) => setForm({ ...form, [k]: e.target.value });
  const [fails, setFails] = useState(0); // wrong passwords in a row: after 3, offer "Forgot password?" plainly
  const run = async (fn: any) => { setError(''); setBusy(true); try { await fn(); } catch (e: any) { setError(e.message); if (/wrong|incorrect|password/i.test(e.message)) setFails((n) => n + 1); } finally { setBusy(false); } };
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => { const on = () => setOnline(true), off = () => setOnline(false); addEventListener('online', on); addEventListener('offline', off); return () => { removeEventListener('online', on); removeEventListener('offline', off); }; }, []);

  // The pharmacy behind this web address (rxposug.com/<pharmacy>)
  useEffect(() => {
    if (!slug || (pharmacy && pharmacy.slug === slug)) return;
    pharmacyInfo(url, slug).then((p) => setPharmacy({ name: p.name, slug: p.slug, logo: p.logo && p.logo.startsWith('/') ? String(url).replace(/\/+$/, '') + p.logo : p.logo })).catch((e) => setPharmacy({ error: e.message }));
  }, [slug]); // eslint-disable-line react-hooks/exhaustive-deps

  // people who could sign in offline here before staff emails stopped being sent to every till
  useEffect(() => { for (const u of db.users) if (u.email && hasOffline(syncCfg.tenant, u.id)) rememberLogin(syncCfg.tenant, u.email, u.id); }, [db.users, syncCfg.tenant]);
  const isUsername = form.email.trim().length > 0 && !form.email.includes('@');
  const signIn = (e: any) => { e.preventDefault(); run(async () => {
    const email = form.email.trim().toLowerCase();
    // Which pharmacy: the one in the web address (rxposug.com/<pharmacy>) or a code typed in; otherwise the cloud decides
    // from the email and password (one pharmacy: straight in; several: "Which pharmacy?"). Usernames are per pharmacy,
    // so a username without a code means this device's pharmacy.
    const code = (form.code.trim() || (!email.includes('@') ? syncCfg.slug || '' : '')).toLowerCase();
    const local = findLogin(db.users, syncCfg.tenant, email);
    const sameStore = !code || [syncCfg.tenant, syncCfg.slug].includes(code);
    setChoices(null);
    try { localStorage.setItem(LAST_EMAIL, email); } catch {}

    if (navigator.onLine) {
      try {
        const r = await cloudLogin(url, email, form.password, twoStep ? twoStep.tenant : code, twoStep ? totp : undefined);
        if (r.twoFactor) { setTwoStep({ tenant: code }); setTotp(''); return; }
        if (r.owner) { openOwner(r.owner.token); return; }
        if (r.choose) { setChoices(r.choose); setOwnerToken(r.ownerToken || ''); return; } // several pharmacies (or also the owner): let them pick
        await finish(r, email);
        return;
      } catch (err: any) {
        if (/more than one pharmacy/i.test(err.message)) { setNeedCode(true); throw err; }
        if (isWeb && networkFailure(err)) throw new Error(WEB_OFFLINE, { cause: err });
        if (!(networkFailure(err) && local && sameStore)) throw err;
        // the cloud can't be reached: fall back to this device's copy of the account
      }
    }
    if (isWeb) throw new Error(WEB_OFFLINE); // the web version keeps nothing on the computer, so it can't sign in offline
    if (!local || !sameStore) throw new Error('No internet connection. The first sign-in on a device needs the internet to download your pharmacy.');
    // Offline: verify against this device's own verifier. A device synced before 0.2 may still carry the old synced
    // hash, so accept that too and let verifyOffline upgrade it to a device-salted verifier for next time.
    const offlineOk = (await verifyOffline(syncCfg.tenant, local.id, form.password)) || (await verifyPassword(local, form.password));
    if (!offlineOk) throw new Error('Wrong email or password.');
    if (local.twoFactor && !trusted(syncCfg.tenant, local.id)) throw new Error('You use two-step sign-in, and this device has not been signed in with your code yet. Connect to the internet once to sign in here.');
    await rememberOffline(syncCfg.tenant, local.id, form.password); // keep this device able to sign in offline next time
    rememberStaff(syncCfg.tenant, local.id);
    setUser({ id: local.id, name: local.name, email: local.email, role: local.role }, { remember });
  }); };

  // ---- forgotten password ----
  const adminPhone = normalizePhone(db.settings.adminWhatsApp || db.settings.phone || '');
  const sendCode = (channel: any) => run(async () => {
    if (!form.email.trim()) throw new Error('Enter your email first.');
    const r = await forgotPassword(url, { email: form.email.trim().toLowerCase(), tenant: form.code.trim().toLowerCase() || undefined, channel });
    setForgot({ stage: 'code', channel, hint: r.hint, message: r.message });
  });
  const confirmReset = (e: any) => { e.preventDefault(); run(async () => {
    if (form.newPassword.length < 10) throw new Error('Use a password of at least 10 characters.');
    await resetPassword(url, { email: form.email.trim().toLowerCase(), tenant: form.code.trim().toLowerCase() || undefined, code: form.otp, password: form.newPassword, channel: forgot.channel });
    toast('Password changed. Sign in with it now.', 'success');
    setForgot(null);
    setForm((f) => ({ ...f, password: '', otp: '', newPassword: '' }));
  }); };

  const finish = async (r: any, email: any) => {
    // a different pharmacy than the one this device holds: say what happens before switching
    if (syncCfg.tenant && r.tenant !== syncCfg.tenant && !(await ask({
      title: `Switch this device to ${r.pharmacy || r.slug}?`,
      message: `This device holds ${syncCfg.pharmacy || syncCfg.slug || 'another pharmacy'}. Signing in to ${r.pharmacy || r.slug} downloads that pharmacy instead (it needs the internet). ${syncCfg.pharmacy || 'The other pharmacy'} stays safe in the cloud, a copy is kept on this device, and changes it has not sent yet are sent first. Its staff sign in again to switch back.`,
      confirmText: `Switch to ${r.pharmacy || r.slug}`, cancelText: 'Cancel',
    }))) return;
    await linkPharmacy({ url, token: r.token, refresh: r.refresh, sid: r.sid, account: email, tenant: r.tenant, slug: r.slug, pharmacy: r.pharmacy, keyUser: r.user?.id });
    if (isNative) await rememberOffline(r.tenant, r.user.id, form.password); // the Windows / Android app can now sign this person in offline
    if (twoStep) try { localStorage.setItem(trustKey(r.tenant, r.user.id), '1'); } catch { /* storage blocked */ }
    setTwoStep(null);
    if (isWeb && r.slug && slug !== r.slug) history.replaceState(null, '', '/' + r.slug + location.hash);
    rememberStaff(r.tenant, r.user.id);
    rememberLogin(r.tenant, email, r.user.id);
    setUser(r.user, { remember });
  };
  const choose = (c: any) => run(async () => {
    if (c.code === '__owner__') { openOwner(ownerToken); return; }
    const email = form.email.trim().toLowerCase();
    const r = await cloudLogin(url, email, form.password, c.code);
    setChoices(null);
    if (r.twoFactor) { setTwoStep({ tenant: c.code }); setTotp(''); return; }
    await finish(r, email);
  });
  // The person whose quick PIN this device holds for the typed email/username (offline sign-in shortcut).
  // E9: the people who signed in on this device lately (never anyone else)
  const recent = recentStaff(syncCfg.tenant).map((id: any) => db.users.find((u: any) => u.id === id && !u.disabled && u.active !== false)).filter(Boolean);
  const [picked, setPicked] = useState<any>(null);
  const initialsOf = (n = '') => n.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?';
  const pinUser = (() => {
    const e = form.email.trim().toLowerCase();
    if (!e) return null;
    const u = findLogin(db.users, syncCfg.tenant, e);
    return isNative && u && hasPin(syncCfg.tenant, u.id) ? u : null;
  })();
  const signInPin = (e: any) => { e.preventDefault(); run(async () => {
    if (!pinUser) throw new Error('No PIN is set on this device for that account.');
    if (pinUser.twoFactor && !trusted(syncCfg.tenant, pinUser.id)) throw new Error('You use two-step sign-in, and this device has not been signed in with your code yet. Use your password.');
    const r = await verifyPin(syncCfg.tenant, pinUser.id, pin);
    if (!r.ok) throw new Error(r.left > 0 ? `Wrong PIN. ${r.left} ${r.left === 1 ? 'try' : 'tries'} left.` : 'Too many wrong PINs. Sign in with your password.');
    setPin(''); setPinMode(false);
    rememberStaff(syncCfg.tenant, pinUser.id);
    setUser({ id: pinUser.id, name: pinUser.name, email: pinUser.email, role: pinUser.role }, { remember });
  }); };

  const codeField = (
    <label className="field"><span>Pharmacy web address or code</span>
      <input value={form.code} onChange={set('code')} placeholder="e.g. citycare-ntinda" autoCapitalize="none" spellCheck={false} /></label>
  );

  const forgotPanel = () => (
    <div className="stack">
      <button type="button" className="btn sm ghost self-start" onClick={() => { setForgot(null); setError(''); }}><ArrowLeft size={14} />Back to sign in</button>
      {forgot.stage === 'ask' ? (
        <>
          <p className="muted center">We'll send a 6-digit code to the email or phone saved on your account.</p>
          <label className="field"><span>Your email</span><input type="email" value={form.email} onChange={set('email')} required autoFocus /></label>
          {(needCode || !slug) && codeField}
          {error && <div className="error" role="alert">{error}</div>}
          <GoogleReset url={url} code={form.code.trim().toLowerCase()} slug={slug || syncCfg.slug} onDone={(email: any) => { setForm((x) => ({ ...x, email, password: '' })); setForgot(null); toast('Password changed with Google. Sign in with the new password.', 'success'); }} />
          <button type="button" className="btn ghost block" disabled={busy || !navigator.onLine} onClick={() => sendCode('email')}><Mail size={16} />Email me a code</button>
          <button type="button" className="btn ghost block" disabled={busy || !navigator.onLine} onClick={() => sendCode('sms')}><MessageSquareText size={16} />Send a code by SMS</button>
          <a className={'btn ghost block' + (adminPhone.length < 12 ? ' disabled-link' : '')} target="_blank" rel="noreferrer"
            href={adminPhone.length >= 12 ? whatsappLink(adminPhone, `Hello, this is ${form.email || '(my email)'}. I forgot my RxPOS password at ${db.settings.name}. Please reset it for me.`) : undefined}>
            <MessageCircle size={16} />Ask my administrator on WhatsApp</a>
          {!navigator.onLine && <p className="muted small center">You're offline. Ask your administrator to reset your password (Users & Roles → Password).</p>}
        </>
      ) : (
        <form onSubmit={confirmReset} className="stack">
          <div className="notice">{forgot.message}{forgot.hint ? ` (${forgot.hint})` : ''}</div>
          <label className="field"><span>6-digit code</span><input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={form.otp} onChange={set('otp')} required autoFocus /></label>
          <label className="field"><span>New password (10+ characters)</span><PasswordInput autoComplete="new-password" value={form.newPassword} onChange={set('newPassword')} required /></label>
          {error && <div className="error" role="alert">{error}</div>}
          <button className="btn primary block" disabled={busy}>{busy ? 'Saving…' : 'Set new password'}</button>
          <button type="button" className="btn sm ghost" onClick={() => setForgot({ stage: 'ask' })}>Didn't get it? Try again</button>
        </form>
      )}
    </div>
  );

  const title = pharmacy?.name ? (slug ? `Sign in to ${pharmacy.name}` : `Sign in · this device: ${pharmacy.name}`) : 'Sign in to your pharmacy';
  return (
    <div className={'auth-page' + (isNative ? ' auth-native' : '')}>
    <div className="auth-bg">
      {/* the brand panel: the website's look (3 Dec 2026, the owner's brief): midnight navy, RxPOS teal, a soft aqua glow */}
      <section className="auth-hero">
        <span className="blob b1" aria-hidden="true" /><span className="blob b2" aria-hidden="true" /><span className="blob b3" aria-hidden="true" /><span className="blob b4" aria-hidden="true" />
        <svg className="auth-wave" viewBox="0 0 400 220" preserveAspectRatio="none" aria-hidden="true"><path d="M0 220 C 120 120, 220 40, 400 30 L 400 220 Z" /><path d="M0 220 C 140 150, 260 90, 400 80 L 400 220 Z" /></svg>
        <div className="brand"><Logo size={34} /> <span className="wordmark">Rx<span className="brand-accent">POS</span></span></div>
        {pharmacy?.logo && pharmacy?.name && <div className="auth-pharmacy"><BrandLogo src={pharmacy.logo} size={40} /><strong>{pharmacy.name}</strong></div>}
        <div className="auth-pitch">
          <h1>Your whole pharmacy, <em>live on one screen.</em></h1>
          <p>Fast sales, safe stock and clear figures. The Windows and Android apps keep selling offline.</p>
          <div className="auth-chips"><span><WifiOff size={14} />Offline on Windows &amp; Android</span><span><ShieldCheck size={14} />Batch &amp; expiry</span><span><Zap size={14} />Mobile Money</span><span><MonitorSmartphone size={14} />PC, phone, web</span></div>
        </div>
        <small>© {new Date().getFullYear()} RxPOS</small>
      </section>
      <div className="auth-side">
        <div className="auth-card">
          <div className="brand big"><BrandLogo src={pharmacy?.logo} size={44} /> <span className="wordmark">Rx<span className="brand-accent">POS</span></span></div>
          <AuthClock />
          {choices ? (
            <div className="stack">
              <button type="button" className="btn sm ghost self-start" onClick={() => { setChoices(null); setError(''); }} disabled={busy}><ArrowLeft size={14} />Back</button>
              <p className="center auth-title"><strong>{choices.some((c: any) => c.code === '__owner__') ? 'Where to?' : 'Which pharmacy?'}</strong><br /><span className="muted small">{choices.some((c: any) => c.code === '__owner__') ? `Choose where to sign in as ${form.email}` : `${form.email} works at ${choices.length} pharmacies`}</span></p>
              <div className="pharmacy-choices">
                {choices.map((c: any) => (
                  <button key={c.code} type="button" className={'pharmacy-choice' + ((c.code === syncCfg.slug) ? ' current' : '')} onClick={() => choose(c)} disabled={busy}>
                    {c.code === '__owner__' ? <Crown size={18} /> : <Building2 size={18} />}
                    <span className="grow"><strong>{c.name}</strong><small className="muted">{c.code === '__owner__' ? 'Manage all pharmacies' : <>{c.code}{c.role ? ` · ${c.role}` : ''}{c.code === syncCfg.slug ? ' · this device' : ''}</>}</small></span>
                    <LogIn size={16} />
                  </button>
                ))}
              </div>
              {error && <div className="error" role="alert">{error}</div>}
              {busy && <p className="muted small center">Signing in…</p>}
            </div>
          ) : twoStep ? (
            <form onSubmit={signIn} className="stack">
              <button type="button" className="btn sm ghost self-start" onClick={() => { setTwoStep(null); setError(''); }} disabled={busy}><ArrowLeft size={14} />Back</button>
              <div className="center twostep-head"><ShieldCheck size={26} /><strong>Two-step sign-in</strong><span className="muted small">{useRc ? 'Type one of the recovery codes you kept when you switched two-step sign-in on (each works once)' : 'Type the 6-digit code from the authenticator app on your phone'}</span></div>
              {useRc
                ? <input className="otp-input" key="rc" value={totp} onChange={(e) => setTotp(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 11))} autoComplete="off" autoCapitalize="characters" placeholder="XXXXX-XXXXX" autoFocus aria-label="Recovery code" required />
                : <input className="otp-input" key="otp" value={totp} onChange={(e) => setTotp(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="000000" autoFocus aria-label="Authenticator code" required minLength={6} />}
              {error && <div className="error" role="alert">{error}</div>}
              <button className="btn primary block" disabled={busy || (useRc ? totp.replace(/-/g, '').length !== 10 : totp.length !== 6)}><LogIn size={16} />{busy ? 'Checking…' : 'Sign in'}</button>
              <button type="button" className="btn sm ghost" onClick={() => { setUseRc((x) => !x); setTotp(''); setError(''); }}>{useRc ? 'Use the code from the app instead' : 'Lost your phone? Use a recovery code'}</button>
              <p className="muted small center">No recovery codes? Your administrator can switch two-step sign-in off for you (Users &amp; Roles).</p>
            </form>
          ) : forgot ? forgotPanel() : pinMode ? (
            <form onSubmit={signInPin} className="stack">
              <button type="button" className="btn sm ghost self-start" onClick={() => { setPinMode(false); setPin(''); setError(''); }} disabled={busy}><ArrowLeft size={14} />Use password instead</button>
              <div className="center twostep-head"><ShieldCheck size={26} /><strong>Quick PIN</strong><span className="muted small">Enter the PIN set on this device{pinUser?.name ? ` for ${pinUser.name}` : ''}</span></div>
              <input className="otp-input" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))} inputMode="numeric" autoComplete="off" placeholder="PIN" autoFocus aria-label="Device PIN" required minLength={4} />
              {/* E7: a clear PIN pad for touch screens (the keyboard still types) */}
              <div className="pin-pad" role="group" aria-label="PIN pad">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'].map((k) => (
                  <button key={k} type="button" className={'pin-key ' + k} aria-label={k === 'back' ? 'Delete a digit' : k === 'clear' ? 'Clear' : k}
                    onClick={() => setPin((p) => (k === 'back' ? p.slice(0, -1) : k === 'clear' ? '' : (p + k).slice(0, 8)))}>{k === 'back' ? '⌫' : k === 'clear' ? 'C' : k}</button>
                ))}
              </div>
              {error && <div className="error" role="alert">{error}</div>}
              <button className="btn primary block" disabled={busy || pin.length < 4}><LogIn size={16} />{busy ? 'Checking…' : 'Sign in'}</button>
            </form>
          ) : (
            <form onSubmit={signIn} className="stack">
              {/* E9: this device's recent staff: tap one, then the PIN (or the password) */}
              {recent.length > 0 && !picked && (
                <div className="recent-staff" role="group" aria-label="Recent staff on this device">
                  {recent.map((u: any) => (
                    <button key={u.id} type="button" className="staff-avatar" onClick={() => { setPicked(u); setForm((f) => ({ ...f, email: u.email || u.username || loginOf(syncCfg.tenant, u.id) })); setError(''); if (isNative && hasPin(syncCfg.tenant, u.id)) setPinMode(true); else setTimeout(() => document.querySelector<any>('.auth-card input[type=password]')?.focus(), 0); }}>
                      <span className="avatar" aria-hidden="true" style={staffColours(u.name)}>{u.photo ? <img src={u.photo} alt="" /> : initialsOf(u.name)}</span><small>{u.name.split(' ')[0]}</small>
                    </button>
                  ))}
                </div>
              )}
              {picked && <button type="button" className="link-btn small" onClick={() => { setPicked(null); setForm((f) => ({ ...f, email: '', password: '' })); }}>Use another account</button>}
              <div className="auth-welcome"><h2>{picked ? `Welcome back, ${picked.name.split(' ')[0]}` : 'Welcome back'}</h2>
                {pharmacy?.error ? <div className="error" role="alert">{pharmacy.error}</div> : <p className="muted auth-title"><Building2 size={15} /> {title}</p>}</div>
              {!online && <div className="notice auth-offline" role="status"><WifiOff size={16} aria-hidden="true" /> {isWeb ? 'You are offline. The web version needs the internet: reconnect, or use the Windows or Android app.' : 'You are offline. You can still sign in on this device with your password or PIN.'}</div>}
              <label className="field with-icon"><span>Email or username</span><span className="input-icon-wrap"><Mail size={16} className="input-icon" aria-hidden="true" /><input type="text" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false} value={form.email} onChange={set('email')} required autoFocus={!form.email} placeholder="you@pharmacy.com or username" /></span></label>
              <label className="field with-icon"><span>Password</span><span className="input-icon-wrap"><Lock size={16} className="input-icon" aria-hidden="true" /><PasswordInput autoComplete="current-password" value={form.password} onChange={set('password')} required autoFocus={!!form.email} placeholder="Your password" /></span></label>
              {(needCode || (isUsername && !slug)) && codeField}
              <div className="row between remember-row">
                {isNative
                  ? <label className="check small"><input type="checkbox" checked={remember} onChange={(e) => keepChoice(e.target.checked)} /><span>Remember me for 7 days</span></label>
                  : <span className="muted small web-note">Online only<span className="web-note-more"> · nothing is kept on this computer</span></span>}
                <button type="button" className="link-btn small" onClick={() => { setForgot({ stage: 'ask' }); setError(''); }}>Forgot password?</button>
              </div>
              {isNative && remember && <p className="muted small remember-note">Stays signed in on this device. Leave it off on a shared computer.</p>}
              {error && <div className="error" role="alert">{error}{fails >= 3 && <> <button type="button" className="link-btn" onClick={() => { setForgot({ stage: 'ask' }); setError(''); setFails(0); }}>Reset your password</button></>}</div>}
              <button className="btn primary block auth-submit" disabled={busy}>{busy ? 'Signing in…' : <>Sign in <ArrowRight size={18} /></>}</button>
              {pinUser && <><div className="or-line"><span>or</span></div>
                <button type="button" className="btn ghost block auth-alt" onClick={() => { setPinMode(true); setError(''); }}><ShieldCheck size={16} />Use the PIN for this device</button></>}
            </form>
          )}
        </div>
        {/* the web version only: continue here, or install the Windows / Android app */}
        {isWeb && !choices && !twoStep && !forgot && <AppDownloads />}
      </div>
    </div>
    </div>
  );
}

/** Forgot password → prove your Gmail / Google account, then choose a new password */
function GoogleReset({ url, code, slug, onDone }: any) {
  const [clientId, setClientId] = useState<any>(null);
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const ref = useRef<any>(null), pwRef = useRef('');
  pwRef.current = pw;
  useEffect(() => { if (navigator.onLine) googleClient(url).then((j) => setClientId(j.clientId)).catch(() => {}); }, [url]);
  useEffect(() => {
    if (!clientId || isNative || !ref.current) return;
    const render = () => {
      window.google.accounts.id.initialize({ client_id: clientId, callback: async ({ credential }: any) => {
        setErr('');
        if (pwRef.current.length < 10) { setErr('Type your new password (10+ characters) first, then press the Google button.'); return; }
        try { const j = await resetWithGoogle(url, { credential, tenant: code || slug || undefined, password: pwRef.current }); onDone(j.email); } catch (e: any) { setErr(e.message); }
      } });
      // as wide as the card allows (Google draws it at a fixed width: 280 px ran off a small phone's screen)
      window.google.accounts.id.renderButton(ref.current, { theme: 'outline', size: 'large', text: 'continue_with', width: Math.max(200, Math.min(280, ref.current.clientWidth || 280)) });
    };
    if (window.google?.accounts?.id) { render(); return; }
    const sc = document.createElement('script'); sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true; sc.onload = render; document.head.appendChild(sc);
  }, [clientId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!clientId) return null;
  if (isNative) return <a className="btn ghost block" href={DEFAULT_CLOUD + '/' + (slug || '') + '#/forgot'} target="_blank" rel="noreferrer">Reset with Google (opens the web page)</a>;
  return (
    <div className="google-reset">
      <p className="muted small center">Reset with the Google (Gmail) account on your RxPOS profile:</p>
      <PasswordInput autoComplete="new-password" placeholder="New password (10+ characters)" value={pw} onChange={(e: any) => setPw(e.target.value)} />
      <div className="google-btn" ref={ref} />
      {err && <div className="error" role="alert">{err}</div>}
      <div className="or-line"><span>or</span></div>
    </div>
  );
}
