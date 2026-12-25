// "This device": what each person can set for the phone, tablet or PC in front of them. Nothing here is shared.
import { useEffect, useRef, useState } from 'react';
import { Banknote, CalendarDays, PanelLeft, PanelTop, Rows3, SlidersHorizontal, LayoutGrid, LayoutDashboard, Palette } from 'lucide-react';
import { DATE_FORMATS } from '../dateformat.ts';
import { RefreshCw, Download, MonitorSmartphone, Smartphone, Monitor, ZoomIn, RotateCw, Volume2, Upload, Play, BellRing, CheckCircle2, AlertTriangle, PanelBottom, Wrench, Contrast } from 'lucide-react';
import { savedTheme } from '../themes.ts';
import { LABEL, VERSION, BUILD, onUpdate, updateNow } from '../update.ts';
import { platformName, isElectron, isAndroid } from '../platform.ts';
import { deviceSettings, setDevice, onDevice, canSwitchView, canRotate, hasTray } from '../device.ts';
import { SOUND_KINDS, TONE_CHOICES, playSound, setCustomSound, soundsOn, setSounds } from '../notify.tsx';
import { askNotifyPermission, notifyPermission } from '../badges.ts';
import { toast, ask } from '../feedback.tsx';
import { useStore, useSyncState, restoreLegacyCopy } from '../store.tsx';
import { storage } from '../storage.ts';
import { historyMonthsOf } from '../sync.ts';
import { idbGet } from '../idb.ts';
import { isWeb } from '../platform.ts';
import { keepsData, reloadForMode } from '../webpolicy.ts';
import { hasOffline, hasPin, OFFLINE_DAYS } from '../offline.ts';
import { Database, WifiOff, Undo2, Keyboard } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { ACTIONS, keyOf, isDefault, setKey, resetKeys, showKey, comboOf } from '../keymap.ts';
import AiSystemDoctor from '../components/AiSystemDoctor.tsx';
import PrinterCard from '../components/PrinterCard.tsx';
import ProLookCard from '../components/ProLookCard.tsx';
import { EXTRAS, saveBehaviour } from '../behaviour.ts';
import { useBehaviour } from '../components/ControlCentre.tsx';
import { SettingsSearch, SettingsGroup, ToggleRow, DangerZone, useFindSetting } from '../components/SettingsKit.tsx';
import { MousePointerClick, BadgeCheck, RotateCcw, Eraser, KeyRound, LockKeyhole, ShieldCheck, LogOut } from 'lucide-react';
import { BAR_CHOICES } from '../landing.ts';
import { canFullScreen, isFullScreen, setFullScreen, onFullScreen } from '../screenfit.ts';
import { Maximize, Gauge } from 'lucide-react';
import { speedReport } from '../speedlog.ts';
import { slowNet } from '../slownet.ts';
import { showDateTime } from '../showdate.ts';

const account = (action: any) => window.dispatchEvent(new CustomEvent('rxpos:account', { detail: action }));

/** Who is signed in here, how they sign in on this device, and Log out (the owner's reference, 2026-11-16) */
const EXTRA_ICONS: Record<string, any> = { cc: SlidersHorizontal, library: LayoutGrid, home: LayoutDashboard, dock: PanelBottom };

function AccountCard() {
  const { user, syncCfg, db } = useStore();
  const me = db.users?.find((u: any) => u.id === user?.id);
  if (!user) return null;
  const initials = user.name.split(/\s+/).map((w: any) => w[0]).slice(0, 2).join('').toUpperCase();
  const pin = isElectron || isAndroid ? hasPin(syncCfg?.tenant, user.id) : false;
  return (
    <section className="account-card" aria-label="Your account">
      <div className="account-head">
        <span className="account-avatar" aria-hidden="true">{initials}</span>
        <div className="grow"><strong className="account-name">{user.name}</strong><span className="muted small">{[me?.email || user.email, user.role].filter(Boolean).join(' · ')}</span></div>
      </div>
      <div className="account-actions">
        <button type="button" className="btn ghost" onClick={() => account('password')}><KeyRound size={16} />Change password</button>
        {(isElectron || isAndroid) && <button type="button" className="btn ghost" onClick={() => account('pin')}><LockKeyhole size={16} />{pin ? 'Quick PIN is set' : 'Set a quick PIN'}</button>}
        {syncCfg?.key?.startsWith('u.') && <button type="button" className="btn ghost" onClick={() => account('others')}><LogOut size={16} />Sign out everywhere else</button>}
        {syncCfg?.key?.startsWith('u.') && <button type="button" className="btn ghost" onClick={() => account('twostep')}><ShieldCheck size={16} />{me?.twoFactor ? 'Two-step sign-in is on' : 'Two-step sign-in'}</button>}
      </div>
      <button type="button" className="account-logout" onClick={() => account('logout')}><LogOut size={17} />Log out</button>
    </section>
  );
}

const Choice = ({ value, onChange, options, label }: any) => (
  <div className="seg" role="radiogroup" aria-label={label}>
    {options.map(([v, text, Icon]: any) => (
      <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>{Icon && <Icon size={15} />}{text}</button>
    ))}
  </div>
);

export default function Device() {
  const [d, setD] = useState(deviceSettings);
  useEffect(() => onDevice(setD), []);
  const b = useBehaviour();
  const { can } = useStore();
  // the theme menu's "Look and size" opens this page at the Look card
  const lookRef = useRef<any>(null);
  const loc = useLocation();
  useEffect(() => { if (loc.state?.tab === 'look') setTimeout(() => lookRef.current?.scrollIntoView({ block: 'start' }), 100); }, [loc.state]);
  const [sound, setSound] = useState(soundsOn);
  const [hc, setHc] = useState(() => savedTheme() === 'high-contrast');
  const setHighContrast = (on: boolean) => {
    const back = (() => { try { return localStorage.getItem('rxpos-theme-before-hc') || ''; } catch { return ''; } })();
    if (on) { try { localStorage.setItem('rxpos-theme-before-hc', savedTheme()); } catch { /* storage blocked */ } }
    dispatchEvent(new CustomEvent('rxpos-set-theme', { detail: on ? 'high-contrast' : back && back !== 'high-contrast' ? back : 'pro' }));
    setHc(on);
  };
  // 1.46: till full-screen mode (Windows app); F11 switches it too, and this follows
  const [full, setFull] = useState(false);
  useEffect(() => { isFullScreen().then(setFull); return onFullScreen(setFull); }, []);
  useFindSetting(true);
  return (
    <div className="page device-page bento-page">
      <div className="page-head"><div><h1>This device</h1><div className="sub">Only changes this {isAndroid ? 'phone or tablet' : isElectron ? 'computer' : 'browser'}. Everyone else keeps their own setup.</div></div></div>
      <AccountCard />
      <div className="device-top">
        <SettingsSearch can={can} />
        <div className="device-switches">
        <SettingsGroup label="Quick switches">
          <ToggleRow icon={Volume2} label="Sounds" desc="Alert and message sounds on this device" checked={sound} onChange={(v: any) => { setSounds(v); setSound(v); }} />
          {canSwitchView && <ToggleRow icon={MousePointerClick} label="Double-tap to zoom" desc="On an empty spot, and again to zoom out" checked={d.doubleTap} onChange={(v: any) => setDevice({ doubleTap: v })} />}
          <ToggleRow icon={BadgeCheck} label="Counts on the app icon" desc="Alerts and messages waiting" checked={d.badges !== false} onChange={(v: any) => setDevice({ badges: v })} />
          <ToggleRow icon={Contrast} label="High contrast" desc="Black words on white with strong borders: easiest to read in bright light" checked={hc} onChange={setHighContrast} />
          {canFullScreen && <ToggleRow icon={Maximize} label="Full screen" desc="RxPOS always opens in full screen, over the taskbar. Minimise it (top right) to see the taskbar. F11 switches for now" checked={full} onChange={async (v: boolean) => { setDevice({ fullScreen: v }); await setFullScreen(v); setFull(v); }} />}
          <ToggleRow icon={Rows3} label="Compact" desc="Shorter rows in tables and a tighter till: more on the screen (also in the till options)" checked={!!d.compactTables} onChange={(v: any) => setDevice({ compactTables: v })} />
        </SettingsGroup>
        {/* 1.22.0 (the owner's clean-up): the extras are off on a new device */}
        <SettingsGroup label="Extras">
          {EXTRAS.map(([id, label, desc]) => <ToggleRow key={id} icon={EXTRA_ICONS[id]} label={label} desc={desc} checked={!!b[id]} onChange={(v: any) => saveBehaviour({ [id]: v })} />)}
        </SettingsGroup>
        </div>
      </div>
      <div className="grid-2">
        <SyncStorage />
        <section className="card">
          <h3><MonitorSmartphone size={18} />Screen</h3>
          {canSwitchView && <>
            <p className="muted small">Desktop view shows the full PC layout. Pinch or double-tap to read the small print.</p>
            <Choice label="Layout" value={d.view} onChange={(view: any) => setDevice({ view })} options={[['auto', 'Automatic', MonitorSmartphone], ['phone', 'Phone view', Smartphone], ['desktop', 'Desktop view', Monitor]]} />
          </>}
          {/* F8: the four pages of the phone's bottom bar (Sell in the middle, More always last) */}
          <fieldset className="bar-pick mt-3">
            <legend className="small"><strong>Phone bottom bar</strong> <span className="muted">· four pages, two either side of Sell; More is always last</span></legend>
            <div className="row gap wrap">
              {[0, 1, 2, 3].map((i) => {
                const cur = d.bottomBar || [];
                const opts = BAR_CHOICES.filter(([, , perm]) => !perm || [].concat(perm).some((x) => can(x)));
                return (
                  <label key={i} className="field"><span>{i < 2 ? `Left ${i + 1}` : `Right ${i - 1}`}</span>
                    <select data-slot={i} value={cur[i] || ''} onChange={(e) => { const next = [...cur]; next[i] = e.target.value; setDevice({ bottomBar: next.filter(Boolean).length ? next.slice(0, 4).map((x) => x || '') : null }); }}>
                      <option value="">{d.bottomBar ? '— none —' : 'Standard'}</option>
                      {opts.map(([path, label]) => <option key={path} value={path} disabled={cur.includes(path) && cur[i] !== path}>{label}</option>)}
                    </select></label>
                );
              })}
              {d.bottomBar && <button type="button" className="link-btn small" onClick={() => setDevice({ bottomBar: null })}>Back to the standard bar</button>}
            </div>
          </fieldset>
          {/* E2: four sizes at a tap, the slider for anything between */}
          <div className="seg text-size-presets mt-3" role="radiogroup" aria-label="Text size">
            {[[0.9, 'Small'], [1, 'Normal'], [1.15, 'Large'], [1.3, 'Extra large']].map(([z, l]: any) => <button key={l} type="button" role="radio" aria-checked={Math.abs(d.zoom - z) < 0.001} className={Math.abs(d.zoom - z) < 0.001 ? 'on' : ''} onClick={() => setDevice({ zoom: z })}>{l}<small> {Math.round(z * 100)}%</small></button>)}
          </div>
          {isElectron && <p className="muted small">Ctrl + and Ctrl − change this size too, Ctrl 0 goes back to Normal.</p>}
          <label className="field mt-3"><span><ZoomIn size={14} /> Text and button size · {Math.round(d.zoom * 100)}%</span>
            <input type="range" min="0.8" max="1.6" step="0.05" value={d.zoom} onChange={(e) => setDevice({ zoom: Number(e.target.value) })} /></label>
          {canSwitchView && <label className="field check"><input type="checkbox" checked={d.doubleTap} onChange={(e) => setDevice({ doubleTap: e.target.checked })} /><span>Double-tap an empty spot to zoom in, and again to zoom out</span></label>}
          {canRotate && <>
            <p className="small sub-label"><RotateCw size={14} /> Rotation</p>
            <Choice label="Rotation" value={d.rotation} onChange={(rotation: any) => setDevice({ rotation })} options={[['auto', 'Turns with the phone'], ['portrait', 'Stay upright'], ['landscape', 'Stay sideways']]} />
          </>}
          {d.zoom !== 1 && <button className="link-btn small" onClick={() => setDevice({ zoom: 1 })}>Back to 100%</button>}
        </section>
        <PrinterCard />
        <section className="card look-card" ref={lookRef}>
          <h3><Palette size={18} />Look</h3>
          <p className="muted small">Choose the colours with the theme button in the top bar (RxPos Pro, Light, Dark, High contrast and any the owner allows); the style below sets how everything looks and moves. High contrast is easiest to read in bright light. Compact, under Quick switches, fits more on the screen.</p>
          <ProLookCard />
          <Choice label="Dashboard tiles" value={d.dashTiles === 'calm' ? 'calm' : 'bold'} onChange={(dashTiles: any) => setDevice({ dashTiles })} options={[['bold', 'Colour (solid colours)'], ['calm', 'Calm (white, a colour edge)']]} />
        </section>
        <section className="card">
          <h3><PanelLeft size={18} />Navigation</h3>
          <p className="muted small">How the pages are listed on wide screens. Phones and tablets always use the floating bar at the bottom, and More opens every page.</p>
          <Choice label="Navigation" value={d.navStyle || 'sidebar'} onChange={(navStyle: any) => setDevice({ navStyle })} options={[['sidebar', 'Sidebar', PanelLeft], ['top', 'Top bar', PanelTop]]} />
          {/* 1.46: the side menu light or dark, whatever the theme (Theme: as the theme has it) */}
          <p className="small sub-label mt-3">Side menu colour</p>
          <Choice label="Top bar" value={d.topbar === 'classic' ? 'classic' : 'centred'} onChange={(topbar: any) => setDevice({ topbar })} options={[['centred', 'Search in the middle'], ['classic', 'Search on the left (as before)']]} />
          <ToggleRow icon={PanelLeft} label="Names under the icons" desc="When the side menu is folded to icons, a small name under each one (as beside the till)" checked={d.railLabels !== false} onChange={(railLabels: any) => setDevice({ railLabels })} />
          <Choice label="Side menu colour" value={d.sideTone || 'theme'} onChange={(sideTone: any) => setDevice({ sideTone })} options={[['theme', 'As the theme'], ['light', 'Light'], ['dark', 'Dark']]} />
        </section>
        <section className="card">
          <h3><CalendarDays size={18} />Dates</h3>
          <p className="muted small">How dates are typed and shown in Add Stock and when correcting deliveries on this device. An expiry can also be typed as month and year (06/2028 = 30 June 2028).</p>
          <Choice label="Date format" value={d.dateFormat || 'dmy'} onChange={(dateFormat: any) => setDevice({ dateFormat })} options={DATE_FORMATS.map(([k, label]) => [k, label])} />
          <ToggleRow icon={CalendarDays} label="Today and Yesterday in lists" desc="Sales, deliveries, expenses and other lists say Today, Yesterday or Tomorrow instead of the date (point at it for the full date). Printouts and downloads keep the full date." checked={typeof d.friendlyDates === 'boolean' ? d.friendlyDates : true} onChange={(friendlyDates: any) => setDevice({ friendlyDates })} />
        </section>
        <section className="card">
          <h3><Banknote size={18} />Amounts</h3>
          <p className="muted small">How amounts are shown on the dashboard's figure cards on this device. Receipts, reports and lists always show the whole amount.</p>
          <Choice label="Amounts on the dashboard" value={d.amountStyle || 'full'} onChange={(amountStyle: any) => setDevice({ amountStyle })} options={[['full', 'Whole (UGX 152,000)'], ['short', 'Short (UGX 152K)']]} />
        </section>
        <Sounds d={d} />
        <Notices d={d} />
        <KeyboardCard d={d} />
        {/* 1.16.0 (the owner's clean-up): the app version and the doctor at the end, the everyday choices first */}
        <Updates />
        <SpeedCard d={d} />
        <AiSystemDoctor />
      </div>
      <DangerZone actions={[
        Object.keys(d.keymap || {}).length > 0 && { icon: RotateCcw, label: 'Reset all keyboard shortcuts', desc: 'Every key back to the standard one', title: 'Put every key back as it was?', text: 'All the shortcuts you changed on this device go back to the standard keys.', confirm: 'Reset the keys', run: () => { resetKeys(); toast('Keyboard shortcuts reset'); } },
        { icon: Eraser, label: 'Reset this device\'s layout', desc: 'Screen, text size, navigation and dashboard back to standard', title: 'Reset this device\'s layout?', text: 'The screen view, text size, rotation, navigation style and your dashboard widgets go back to the standard ones on this device only. Nothing in the pharmacy is changed.', confirm: 'Reset the layout', run: () => { setDevice({ view: 'auto', zoom: 1, rotation: 'auto', navStyle: 'sidebar', dash: undefined }); toast('This device\'s layout is back to standard'); } },
      ]} />
    </div>
  );
}

export function Updates() {
  const [u, setU] = useState<any>({ status: 'current' });
  const [busy, setBusy] = useState(false);
  useEffect(() => onUpdate(setU), []);
  // the Windows app: which copy runs, the installed one or a downloaded update (an older copy must never hide a newer
  // installation: 1.44.2)
  const shell = (window as any).rxposShell;
  const [info, setInfo] = useState<any>(null);
  useEffect(() => { shell?.updateInfo?.().then(setInfo).catch(() => {}); }, [shell, u.status]);
  const stale = !!info && BUILD > 0 && info.installed > BUILD; // the files on screen are older than the installed ones
  const repair = async () => {
    if (!(await ask({ title: 'Repair updates?', message: 'RxPOS forgets the updates it downloaded and restarts on the version installed on this computer. It then downloads the newest version again. Your pharmacy, open sale and held sales are not touched.', confirmText: 'Repair and restart' }))) return;
    await shell.repairUpdates();
  };
  const when = String(LABEL).replace(/^1\.0 · /, '');
  const go = async () => {
    setBusy(true);
    const r = await updateNow();
    setBusy(false);
    if (r.status === 'current') toast(`You already have the latest version (${VERSION === 'dev' ? LABEL : VERSION})`, 'success');
    else if (r.status === 'shell') toast('This version needs the new installer. Ask your RxPOS provider for it.', 'warn');
    else if (r.status === 'error') toast(r.error || 'Could not reach the update server. Check the internet and try again.', 'error');
  };
  const working = busy || u.status === 'checking' || u.status === 'downloading';
  const line = { checking: 'Looking for a newer version…', downloading: `Downloading the new version…${u.percent ? ` ${u.percent}%` : ''}`, ready: `Version ${u.latest?.label || ''} is downloaded and ready`, shell: 'The newest version needs a fresh installer', error: u.error, current: u.latest ? 'You have the latest version' : 'Updates install by themselves when the app is quiet' }[u.status as 'checking'];
  return (
    <section className="card update-card">
      <h3><RefreshCw size={18} />App version</h3>
      <div className="update-hero">
        <span className={'update-orb' + (working ? ' spin' : '') + (u.status === 'ready' ? ' ready' : '')}>{u.status === 'error' || u.status === 'shell' ? <AlertTriangle size={26} /> : u.status === 'current' && u.latest ? <CheckCircle2 size={26} /> : <Download size={26} />}</span>
        <div>
          <strong>RxPOS {VERSION === 'dev' ? LABEL : VERSION}</strong>
          <div className="muted small">{platformName}{VERSION === 'dev' ? '' : ` · built ${when}`}</div>
          {info && <div className="muted small update-source">{info.source === 'downloaded' ? `Running a downloaded update (build ${info.running}); installed: build ${info.installed}` : `Running the installed version (build ${info.installed})`}</div>}
          {stale && <div className="small text-warn" role="alert">An older copy (build {BUILD}) is running instead of the installed build {info.installed}. Press Repair updates.</div>}
          <div className={'small ' + (u.status === 'error' || u.status === 'shell' ? 'text-warn' : 'muted')}>{line}</div>
        </div>
      </div>
      <button className="btn primary big" disabled={working} onClick={go}>
        {working ? <><span className="spinner sm" />{u.status === 'downloading' ? 'Downloading…' : 'Checking…'}</> : u.status === 'ready' ? <><RefreshCw size={17} />Restart into the new version</> : <><Download size={17} />Update to the latest version</>}
      </button>
      <p className="muted small">Your open sale, Add Stock drafts and held sales stay put through the update.</p>
      {shell?.repairUpdates && <button type="button" className={'btn ' + (stale ? 'primary' : 'ghost') + ' update-repair'} onClick={repair}><Wrench size={16} />Repair updates</button>}
    </section>
  );
}

function Sounds({ d }: any) {
  const [on, setOn] = useState(soundsOn);
  const file = useRef<any>(null);
  const [forKind, setForKind] = useState<any>('');
  const choose = (kind: any, tone: any) => {
    if (tone === 'custom') { setForKind(kind); file.current.click(); return; }
    setDevice({ sounds: { ...d.sounds, [kind]: tone } });
    if (tone !== 'off') playSound(kind, { tone });
  };
  const picked = async (e: any) => {
    const f = e.target.files![0]; e.target.value = '';
    if (!f) return;
    try { await setCustomSound(forKind, f); setDevice({ sounds: { ...d.sounds, [forKind]: 'custom' }, names: { ...(d.names || {}), [forKind]: f.name } }); playSound(forKind); toast(`"${f.name}" will play for ${SOUND_KINDS.find((k) => k[0] === forKind)[1].toLowerCase()}`, 'success'); }
    catch (err: any) { toast(err.message || 'That file could not be played. Try an MP3 or WAV.', 'error'); }
  };
  return (
    <section className="card">
      <h3><Volume2 size={18} />Notification sounds</h3>
      <label className="field check"><input type="checkbox" checked={on} onChange={(e) => { setSounds(e.target.checked); setOn(e.target.checked); }} /><span>Play sounds on this device</span></label>
      <label className="field"><span>Volume · {Math.round(d.volume * 100)}%</span><input type="range" min="0" max="1" step="0.05" value={d.volume} disabled={!on} onChange={(e) => setDevice({ volume: Number(e.target.value) })} onPointerUp={() => playSound('message')} /></label>
      <div className="sound-list">
        {SOUND_KINDS.map(([kind, label, def]) => {
          const cur = d.sounds[kind] || def;
          return (
            <div key={kind} className="sound-row">
              <span className="grow">{label}{cur === 'custom' && <small className="muted"> · {d.names?.[kind] || 'your file'}</small>}</span>
              <select value={cur} disabled={!on} onChange={(e) => choose(kind, e.target.value)} aria-label={`Sound for ${label}`}>
                {TONE_CHOICES.filter(([id]) => id !== 'ringback').map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                <option value="custom">{cur === 'custom' ? 'My file (change…)' : 'My own file…'}</option>
                <option value="off">Silent</option>
              </select>
              <button className="icon-btn" disabled={!on || cur === 'off'} title="Play it" onClick={() => playSound(kind, { tone: cur === 'custom' ? undefined : cur })}><Play size={15} /></button>
            </div>
          );
        })}
      </div>
      <input ref={file} type="file" hidden accept="audio/*" onChange={picked} />
      <p className="muted small"><Upload size={12} /> Your own sound can be any short MP3, WAV, OGG or M4A file under 1.5 MB.</p>
    </section>
  );
}

function Notices({ d }: any) {
  const [perm, setPerm] = useState(notifyPermission());
  return (
    <section className="card">
      <h3><BellRing size={18} />When RxPOS is in the background</h3>
      <p className="muted small">New messages, calls and stock alerts pop up {isAndroid ? 'in the phone’s notification shade and as a dot on the app icon' : isElectron ? 'in the corner of the screen and as a number on the taskbar icon' : 'as system notifications, with a number on the app icon if RxPOS is installed'}.</p>
      {perm === 'granted'
        ? <div className="status-line ok"><CheckCircle2 size={16} />Notifications are allowed</div>
        : <button className="btn ghost" onClick={async () => setPerm(await askNotifyPermission())}><BellRing size={16} />{perm === 'denied' ? 'Notifications are blocked: allow them in the system settings' : 'Allow notifications'}</button>}
      <label className="field check mt-3"><input type="checkbox" checked={d.badges} onChange={(e) => setDevice({ badges: e.target.checked })} /><span>Show the unread count on the app icon</span></label>
      {hasTray && <label className="field check"><input type="checkbox" checked={d.tray} onChange={(e) => setDevice({ tray: e.target.checked })} /><span><PanelBottom size={14} /> Offer to keep running in the system tray when the window is closed, so messages and calls still come through</span></label>}
    </section>
  );
}

/** 1.46 speed report: how quickly this device opened the app and its pages this session, its connection, and the
 *  slow-connection mode (src/speedlog.ts, src/slownet.ts). Nothing here is sent anywhere. */
function SpeedCard({ d }: any) {
  const [r, setR] = useState(() => speedReport());
  useEffect(() => { const id = setInterval(() => setR(speedReport()), 3000); return () => clearInterval(id); }, []);
  const s = (ms: any) => (ms == null ? '—' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
  const verdict = r.median == null ? '' : r.median < 300 ? 'quick' : r.median < 1000 ? 'fine' : 'slow: try Slow connection, or close other programs';
  return (
    <section className="card speed-card">
      <h3><Gauge size={18} />Speed</h3>
      <ul className="sync-facts">
        <li>The app opened in <b>{s(r.start)}</b></li>
        <li>{r.pages ? <>Pages open in about <b>{s(r.median)}</b> ({r.pages} opened{verdict ? `, ${verdict}` : ''}){r.slowest && r.slowest.ms > 1000 ? <>; slowest {r.slowest.to} {s(r.slowest.ms)}</> : null}</> : 'Open a few pages to see how quickly they open'}</li>
        {r.net && <li>Connection: {r.net.type ? r.net.type.toUpperCase() : 'unknown'}{r.net.down != null ? ` · about ${r.net.down} Mbps` : ''}{r.net.rtt != null ? ` · ${r.net.rtt} ms round trip` : ''}{r.net.saveData ? ' · data saving on' : ''}</li>}
      </ul>
      <Choice label="Slow connection" value={d.slowNet || 'auto'} onChange={(slowNet: any) => setDevice({ slowNet })} options={[['auto', 'Automatic (on 2G or data saving)'], ['on', 'On'], ['off', 'Off']]} />
      <p className="muted small">{slowNet() ? 'On now: ' : 'When on, '}pages load only when opened and medicine photos show their first letter, so the till and sync get the line. Sales, stock and sync work as usual.</p>
    </section>
  );
}

/**
 * Where this device's work stands: what is waiting for the cloud, changes the cloud refused (kept here for review,
 * never dropped), storage use, whether the Windows/Android app is ready to work offline, and recovery after the 1.6
 * storage upgrade. The web version is online only and keeps nothing on the computer (src/webpolicy.ts).
 */
function SyncStorage() {
  const { syncCfg, saveSyncCfg, syncNow, user, db, pullAll } = useStore();
  const { pending, storageIssue, syncStatus } = useSyncState();
  const [rejected, setRejected] = useState<any>([]);
  const [est, setEst] = useState<any>(null);
  const [legacy, setLegacy] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { storage().rejected().then(setRejected).catch(() => {}); }, [syncStatus]);
  useEffect(() => {
    if (!keepsData()) return;
    navigator.storage?.estimate?.().then(setEst).catch(() => {});
    Promise.all([idbGet('t:sales'), idbGet('migrated-v1-removed')]).then(([old, removed]) => setLegacy(!!old && !removed)).catch(() => {});
  }, []);
  const app = !isWeb;
  const data = !!syncCfg?.lastSync && db.products.length > 0;
  const signIn = user && hasOffline(syncCfg?.tenant, user.id);
  const ready = app && data && signIn;
  const run = async (fn: any) => { setBusy(true); try { await fn(); } catch (e: any) { toast(e.message, 'error'); } finally { setBusy(false); } };
  const mb = (n: any) => (n / 1e6).toFixed(n < 1e7 ? 1 : 0) + ' MB';
  const Row = ({ ok, children }: any) => <li className={'status ' + (ok ? 'ok' : 'warn')}><i aria-hidden="true" />{children}</li>;
  return (
    <section className="card sync-card">
      <h3><Database size={18} />Sync &amp; storage</h3>
      <p className="small">{app ? 'This app keeps the pharmacy on this device and works without internet; changes go to the cloud when it is reachable.'
        : 'The web version is online only: it keeps nothing on this computer. For offline work, use the Windows or Android app.'}</p>
      <ul className="sync-facts">
        <li><b>{pending}</b> change{pending === 1 ? '' : 's'} waiting for the cloud{syncStatus.lastSync ? ` · last synced ${showDateTime(syncStatus.lastSync)}` : ''}</li>
        {est?.usage != null && <li>Using {mb(est.usage)}{est.quota ? ` of ${mb(est.quota)} available` : ''}</li>}
      </ul>
      {storageIssue && <div className="error">{storageIssue}</div>}
      {Math.abs(syncStatus?.clockSkew || 0) > 120000 && (
        <div className="notice warn-notice" role="alert">
          <strong>This device's clock is {Math.round(Math.abs(syncStatus.clockSkew) / 60000)} minutes {syncStatus.clockSkew < 0 ? 'behind' : 'ahead of'} the cloud</strong>
          <p className="small">Changes are timed by this clock, so a clock that is behind can lose to older changes made on other devices. Set the date and time to automatic in this device's settings.</p>
        </div>
      )}
      {rejected.length > 0 && (
        <div className="notice warn-notice">
          <strong>{rejected.length} change{rejected.length === 1 ? ' was' : 's were'} not applied by the cloud</strong>
          <p className="small">They are kept here so nothing disappears silently. Usually the person who made them didn't have permission (ask an administrator to make the change), the record was too large, or the cloud already had a newer copy (then the cloud's copy is now on this device, and the owner can see the version that was not applied under sale checks).</p>
          <ul className="small">{rejected.slice(-8).map((r: any, i: any) => <li key={i}>{r.t} · {r.id} · {showDateTime(r.at || Date.now())} — {r.reason}</li>)}</ul>
          <button className="btn sm ghost" onClick={() => run(async () => { if (await ask({ title: 'Clear the refused changes?', message: 'Only clear them once someone has made them again with the right permission. They are not sent anywhere.', confirmText: 'Clear' })) { await storage().clearRejected(); setRejected([]); } })}>Reviewed: clear the list</button>
        </div>
      )}
      {app && (
        <>
          <h4 className="small sub-label">{ready ? <><CheckCircle2 size={14} className="text-ok" /> Ready to work offline</> : <><AlertTriangle size={14} className="text-warn" /> Not ready to work offline yet</>}</h4>
          <ul className="sync-check">
            <Row ok={data}>{data ? `Pharmacy downloaded (${db.products.length.toLocaleString()} medicines)` : 'Downloading the pharmacy… keep the internet on'}</Row>
            <Row ok={signIn}>{signIn ? `You can sign in here offline for ${OFFLINE_DAYS} days after each online sign-in` : 'Sign out and sign in once with the internet so you can sign in here offline'}</Row>
          </ul>
          <p className="muted small"><WifiOff size={12} /> Without internet, sales, stock, prescriptions and reports keep working. Mobile Money requests, SMS, AI prescription reading, drug information look-ups and Google sign-in need the internet; a Mobile Money payment can still be recorded with the customer&apos;s transaction ID.</p>
        </>
      )}
      {app && syncCfg?.url && (
        <div className="row gap mt-3">
          <button className="btn ghost" disabled={busy || syncStatus?.state === 'syncing'} onClick={() => run(async () => {
            if (!(await ask({ title: 'Download everything again?', message: 'This device downloads the whole pharmacy from the cloud again and adds anything it is missing. Nothing is deleted and unsent sales are sent first. It can take a few minutes and uses about as much data as the first download, so use Wi-Fi on a phone.', confirmText: 'Download everything' }))) return;
            const r = await pullAll();
            if (r?.state === 'ok') toast(`Done: ${(r.pulled || 0).toLocaleString()} records checked against the cloud`, 'success');
            else if (r?.error) toast(r.error, 'error');
          })}><Download size={16} />Download everything again</button>
        </div>
      )}
      {app && syncCfg?.url && (
        // stage 4 of the faster sync (docs/SYNC-HISTORY-WINDOW.md): how much history this device keeps
        <label className="field mt-3 max-w-520">
          <span>History kept on this device</span>
          <select aria-label="History kept on this device" value={String(historyMonthsOf(syncCfg))} disabled={syncStatus?.state === 'syncing'}
            onChange={async (e) => { await saveSyncCfg({ ...syncCfg, historyMonths: Number(e.target.value) }); syncNow(); }}>
            <option value="0">Everything</option>
            <option value="24">The last 24 months</option>
            <option value="12">The last 12 months{historyMonthsOf(null) === 12 ? ' (recommended)' : ''}</option>
            <option value="6">The last 6 months{historyMonthsOf(null) === 6 ? ' (recommended for this phone)' : ''}</option>
          </select>
          <small className="muted">Older sales, stock movements and payments stay in the cloud and are never deleted. Stock, debts and cash stay exact. Reports and Sales history fetch the older part from the cloud when your dates go back further (that needs the internet). Unpaid sales and purchases always stay on this device.{syncCfg.window ? ` Keeping records from ${syncCfg.window}.` : ''}</small>
        </label>
      )}
      {legacy && (
        <div className="row gap">
          <button className="btn ghost" disabled={busy} onClick={() => run(async () => {
            if (await ask({ title: 'Restore the copy from before the 1.6 upgrade?', message: 'Use this only if something is missing after the upgrade. The device goes back to that copy and then downloads everything again from the cloud.', confirmText: 'Restore', danger: true })) { await restoreLegacyCopy(); reloadForMode(); }
          })}><Undo2 size={16} />Restore the copy from before the upgrade</button>
        </div>
      )}
    </section>
  );
}

/**
 * The keyboard map for this device (src/keymap.ts): every shortcut, the key it has now, and Change / Default. A key
 * another action uses moves to the new one. A letter pressed and then another within a moment is a two-key sequence.
 */
function KeyboardCard({ d }: any) {
  const location = useLocation();
  const ref = useRef<any>(null);
  const [rec, setRec] = useState<any>(null); // the action whose key is being recorded
  useEffect(() => { if (location.state?.tab === 'keyboard') setTimeout(() => ref.current?.scrollIntoView({ block: 'start' }), 100); }, [location.state]);
  useEffect(() => {
    if (!rec) return undefined;
    let first = '', timer: any;
    const done = (k: any) => { clearTimeout(timer); setKey(rec, k); setRec(null); toast(`${ACTIONS.find(([id]) => id === rec)[1]}: ${showKey(k)}`); };
    const onKey = (e: any) => {
      const c = comboOf(e);
      if (!c) return;
      e.preventDefault(); e.stopImmediatePropagation(); // the key being set must not also do what it does now
      if (c === 'Escape' && !first) { setRec(null); return; }
      const plain = c.length === 1 && c !== ' ' && c !== '?';
      if (first) { done(plain ? `${first} ${c}` : first); return; }
      if (plain && !rec.startsWith('list:')) { first = c; timer = setTimeout(() => done(first), 1200); return; } // maybe the first of two keys
      done(c);
    };
    window.addEventListener('keydown', onKey, true);
    return () => { clearTimeout(timer); window.removeEventListener('keydown', onKey, true); };
  }, [rec]);
  const groups = [...new Set<any>(ACTIONS.map(([, , g]) => g))];
  return (
    <section className="card keyboard-card" ref={ref} id="keyboard">
      <h3><Keyboard size={18} />Keyboard</h3>
      <p className="muted small">The shortcuts on this device. Press ? on any page to see them. To change one, press Change and then the new key: a letter and then another (G then S) makes a two-key shortcut.</p>
      {groups.map((g) => (
        <div key={g}>
          <h4 className="keys-group">{g}</h4>
          <table className="keys-table"><tbody>
            {ACTIONS.filter(([, , grp]) => grp === g).map(([id, label]) => (
              <tr key={id} className={rec === id ? 'recording' : ''}>
                <td>{label}</td>
                <td><kbd>{rec === id ? 'Press a key…' : showKey(keyOf(id))}</kbd>{!isDefault(id) && <small className="muted"> changed</small>}</td>
                <td className="actions">
                  <button className="btn sm" aria-label={`Change the key for ${label}`} onClick={() => setRec(rec === id ? null : id)}>{rec === id ? 'Cancel' : 'Change'}</button>
                  {!isDefault(id) && <button className="btn sm ghost" onClick={() => { setKey(id, ACTIONS.find(([x]) => x === id)[3]); }}>Default</button>}
                  {keyOf(id) && <button className="btn sm ghost" title="No key for this" onClick={() => setKey(id, '')}>Off</button>}
                </td>
              </tr>
            ))}
          </tbody></table>
        </div>
      ))}
      {Object.keys(d.keymap || {}).length > 0 && <button className="btn" onClick={async () => { if (await ask({ title: 'Put every key back as it was?', message: 'All the shortcuts on this device go back to the standard keys.', confirmText: 'Reset' })) resetKeys(); }}>Reset all keys</button>}
    </section>
  );
}

