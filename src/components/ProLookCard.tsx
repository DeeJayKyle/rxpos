// Appearance → Look (15 Dec 2026, the owner's choice, from RxPos Pro): the style (RxPos Pro or Clinic), corners, an
// accent on top of any look, shapes beside colours, a look for each time of day, dark at set hours and a look of the
// day; for each person "keep my look" (it follows them to any till), and for administrators a look for each role.
import { useEffect, useState } from 'react';
import { Palette, Camera } from 'lucide-react';
import { useStore, put } from '../store.tsx';
import { STYLES, savedStyle, saveStyle, applyStyle } from '../surface.ts';
import { ACCENTS, allowedThemes, savedAccent, savedTheme } from '../themes.ts';
import { savedLook, saveLook } from '../prolook.ts';
import { DEFAULT_ROLES } from '../access.ts';
import { toast } from '../feedback.tsx';

/** A picture made small (96 px square, JPEG) so it travels with the staff record */
function smallPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => { const c = document.createElement('canvas'); c.width = c.height = 96; const k = Math.min(img.width, img.height);
      c.getContext('2d')!.drawImage(img, (img.width - k) / 2, (img.height - k) / 2, k, k, 0, 0, 96, 96); URL.revokeObjectURL(url); resolve(c.toDataURL('image/jpeg', .8)); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad image')); };
    img.src = url;
  });
}

const Seg = ({ value, onChange, options, label }: any) => (
  <div className="seg" role="radiogroup" aria-label={label}>
    {options.map(([v, text, sw]: any) => (
      <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>
        {sw && <i aria-hidden="true" style={{ display: 'inline-block', width: 12, height: 12, borderRadius: 99, background: sw, marginRight: 6, verticalAlign: -1 }} />}{text}
      </button>
    ))}
  </div>
);

export default function ProLookCard() {
  const { db, user, can, update, saveSettings } = useStore() as any;
  const [style, setStyle] = useState(savedStyle);
  const [accent, setAccent] = useState(savedAccent);
  const [p, setP] = useState(savedLook);
  const [frame, setFrame] = useState(false);
  useEffect(() => { (window as any).rxposShell?.proFrame?.().then((on: boolean) => setFrame(!!on)).catch(() => {}); }, []);
  const list = allowedThemes(db.license?.[0]?.branding);
  const lightLooks = list.filter((t: any) => t.base === 'light');
  const set = (patch: any) => setP(saveLook(patch));
  useEffect(() => { applyStyle(style); saveStyle(style); }, [style]);
  const pickAccent = (id: string) => { setAccent(id); window.dispatchEvent(new CustomEvent('rxpos:accent', { detail: id })); };
  const me = (db.users || []).find((u: any) => u.id === user?.id);
  const keepMine = (on: boolean) => update((d: any) => { put(d, 'users', { ...me, look: on ? { theme: savedTheme() } : null }); })
    .then(() => toast(on ? 'Your look now follows you to any till.' : 'Each till keeps its own look again.'));
  const roleLook = db.settings?.lookByRole || {};
  const setRole = (role: string, theme: string) => saveSettings({ ...db.settings, lookByRole: { ...roleLook, [role]: theme || undefined } });
  const themeSelect = (value: string, onChange: (v: string) => void, label: string, none = 'This device\'s look') => (
    <select aria-label={label} value={value || ''} onChange={(e) => onChange(e.target.value)}>
      <option value="">{none}</option>
      {list.map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}
    </select>
  );
  return (
    <>
      <p className="small sub-label">Style</p>
      <Seg label="Style" value={style} onChange={setStyle} options={STYLES.map((s) => [s.id, s.name])} />
      <p className="muted small">{STYLES.find((s) => s.id === style)?.hint}</p>
      <p className="small sub-label mt-3">Corners</p>
      <Seg label="Corners" value={p.corners} onChange={(corners: any) => set({ corners })} options={[['soft', 'Soft'], ['crisp', 'Crisp']]} />
      <p className="small sub-label mt-3">Accent</p>
      <Seg label="Accent" value={accent} onChange={pickAccent} options={[['', 'The look\'s own'], ...ACCENTS.map((a) => [a.id, a.name, a.light[0]])]} />
      <label className="field check mt-3"><input type="checkbox" checked={p.shapes} onChange={(e) => set({ shapes: e.target.checked })} /><span>Shapes beside colours (✓ ▲ ✕), for colour-blind staff</span></label>
      <label className="field check"><input type="checkbox" checked={p.darkHours.on} onChange={(e) => set({ darkHours: { ...p.darkHours, on: e.target.checked } })} /><span>Dark at set hours</span></label>
      {p.darkHours.on && <div className="row gap wrap">
        <label className="field"><span>From</span><input type="time" value={p.darkHours.from} onChange={(e) => set({ darkHours: { ...p.darkHours, from: e.target.value } })} /></label>
        <label className="field"><span>To</span><input type="time" value={p.darkHours.to} onChange={(e) => set({ darkHours: { ...p.darkHours, to: e.target.value } })} /></label>
      </div>}
      <label className="field check"><input type="checkbox" checked={p.schedule.on} onChange={(e) => set({ schedule: { ...p.schedule, on: e.target.checked } })} /><span>A look for each time of day</span></label>
      {p.schedule.on && <div className="row gap wrap">
        {(['morning', 'afternoon', 'evening'] as const).map((k) => (
          <label key={k} className="field"><span>{k[0].toUpperCase() + k.slice(1)}</span>{themeSelect((p.schedule as any)[k], (v) => set({ schedule: { ...p.schedule, [k]: v } }), k)}</label>
        ))}
      </div>}
      <label className="field check"><input type="checkbox" checked={p.themeOfDay} disabled={lightLooks.length < 2} onChange={(e) => set({ themeOfDay: e.target.checked })} /><span>A different look each day{lightLooks.length < 2 ? ' (needs more than one look allowed)' : ''}</span></label>
      {(window as any).rxposShell?.setProFrame && <label className="field check"><input type="checkbox" checked={frame} onChange={(e) => { setFrame(e.target.checked); (window as any).rxposShell.setProFrame(e.target.checked); toast('Takes effect the next time RxPOS starts'); }} /><span>Windows: RxPos Pro window glass (from the next start)</span></label>}
      {me && <label className="field check"><input type="checkbox" checked={!!me.look} onChange={(e) => keepMine(e.target.checked)} /><span>Keep my look: it follows me to any till I sign in to</span></label>}
      {me && <div className="row gap mt-3 photo-row">
        {me.photo ? <img className="staff-face" src={me.photo} alt="" width={44} height={44} /> : null}
        <label data-act="file" className="btn ghost sm"><Camera size={15} />{me.photo ? 'Change my photo' : 'Add my photo'}<input type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { const photo = await smallPhoto(f); await update((d: any) => { put(d, 'users', { ...me, photo }); }); toast('Your photo shows beside your name'); } catch { toast('Could not read that picture', 'warn'); } }} /></label>
        {me.photo && <button data-act="stop" type="button" className="btn ghost sm" onClick={() => update((d: any) => { put(d, 'users', { ...me, photo: null }); })}>Remove</button>}
      </div>}
      {can?.('settings.manage') && <>
        <p className="small sub-label mt-3">The day (for the whole pharmacy)</p>
        <div className="row gap wrap">
          <label className="field"><span>Sales target for a day</span><input type="number" min="0" step="any" defaultValue={db.settings?.salesTarget || ''} onBlur={(e) => saveSettings({ ...db.settings, salesTarget: Number(e.target.value) || 0 })} /></label>
          <label className="field"><span>Closing time (a reminder 30 minutes before)</span><input type="time" defaultValue={db.settings?.closingTime || ''} onBlur={(e) => saveSettings({ ...db.settings, closingTime: e.target.value })} /></label>
        </div>
        <p className="small sub-label mt-3"><Palette size={14} /> A look for each role (where nobody has kept their own)</p>
        <div className="row gap wrap">
          {DEFAULT_ROLES.map((r) => <label key={r.id} className="field"><span>{r.name}</span>{themeSelect(roleLook[r.id], (v) => setRole(r.id, v), r.name + ' look', 'No set look')}</label>)}
        </div>
      </>}
    </>
  );
}
