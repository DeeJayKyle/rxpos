// The theme button and this device's colours (split out, 2026-12; code unchanged)
import { useState, useEffect, useRef } from 'react';
import { startupTheme, setBrandColor, themeById, applyTheme, savedMode, savedAccent, saveTheme, saveAccent, saveMode, savedTheme, allowedThemes, currentThemeId, systemDark, twinFor, paletteFor, THEME_GROUPS } from '../themes.ts';
import { savedStyle, applyStyle, saveStyle } from '../surface.ts';
import { useStore } from '../store.tsx';
import { Sun, Moon, MonitorSmartphone, Palette, SlidersHorizontal } from 'lucide-react';
import { NavLink } from 'react-router-dom';


/** The device's colour theme (any theme the owner allows for this pharmacy) and whether it follows the system */
export function useTheme(brandColor: any) {
  const [theme, setTheme] = useState(startupTheme);
  // the Brand colour theme in the pharmacy's colour (Settings → Receipts & stock), repainted when it changes
  useEffect(() => { setBrandColor(brandColor); if (themeById(theme).id.startsWith('brand')) applyTheme(theme); }, [brandColor]); // eslint-disable-line react-hooks/exhaustive-deps
  const [mode, setMode] = useState(savedMode);
  const [accent, setAccent] = useState(savedAccent);
  useEffect(() => { applyTheme(theme, accent); saveTheme(theme); saveAccent(accent); }, [theme, accent]);
  useEffect(() => saveMode(mode), [mode]);
  // This device → Quick switches → High contrast (16 Dec 2026): on, it remembers the theme to go back to
  useEffect(() => {
    const on = (e: any) => { if (e.detail === 'system') return setMode('system'); setMode(''); setTheme(e.detail); };
    addEventListener('rxpos-set-theme', on); return () => removeEventListener('rxpos-set-theme', on);
  }, []);
  // Appearance → Look → Accent
  useEffect(() => { const on = (e: any) => setAccent(e.detail || ''); window.addEventListener('rxpos:accent', on); return () => window.removeEventListener('rxpos:accent', on); }, []);
  return [theme, setTheme, mode, setMode, accent, setAccent];
}


/** The device's surface style (glass, clay, skeuomorphism, neumorphism, or flat) */
export function useSurface() {
  const [style, setStyle] = useState(() => savedStyle());
  useEffect(() => { applyStyle(style); saveStyle(style); }, [style]);
  return [style, setStyle];
}


/** The theme menu (1.22.0, the owner's clean-up): Light / Dark / System and the four themes. The colour level, gradient
 *  and surface style moved to Appearance → Look (src/components/LookExtras.tsx). */
// 1.42: with every look allowed, the owner's default look is what a device starts on until someone picks one there
let ownerDefaultDue = !savedTheme();

export function ThemePicker({ theme, setTheme, mode, setMode }: any) {
  const { db } = useStore();
  const branding = db.license?.[0]?.branding;
  const list = allowedThemes(branding);
  const [open, setOpen] = useState(false);
  const ref = useRef<any>();
  const current = themeById(theme);
  // Keep within what the owner allows for this pharmacy
  useEffect(() => {
    const d = currentThemeId(branding?.defaultTheme || '');
    if (ownerDefaultDue && d && list.some((t) => t.id === d)) { ownerDefaultDue = false; if (theme !== d) setTheme(d); }
  }, [branding]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (list.length && !list.some((t) => t.id === theme)) { const d = currentThemeId(branding?.defaultTheme || ''); setTheme(d && list.some((t) => t.id === d) ? d : list[0].id); } }, [branding]); // eslint-disable-line react-hooks/exhaustive-deps
  // Follow system: light or dark with the operating system, live when it changes
  useEffect(() => {
    if (mode !== 'system') return;
    const follow = () => setTheme((cur: any) => { const b = systemDark() ? 'dark' : 'light', tw = twinFor(cur, b); return tw && list.some((t) => t.id === tw) ? tw : paletteFor(b, list, branding?.defaultTheme); });
    follow();
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener?.('change', follow);
    return () => mq.removeEventListener?.('change', follow);
  }, [mode, branding]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickBase = (base: any) => {
    setMode('');
    if (current?.base === base) return;
    const tw = twinFor(theme, base); // Dark keeps this theme's colours (its dark twin), Light goes back
    setTheme(tw && list.some((t) => t.id === tw) ? tw : paletteFor(base, list, branding?.defaultTheme));
  };
  // the list shows each theme once; its dark twin is reached with Dark
  const shownList = list.filter((t) => !t.twinOf);
  const isOn = (t: any) => t.id === theme || t.id + '-dark' === theme;
  const pick = (t: any) => current?.base === 'dark' && twinFor(t.id, 'dark') ? twinFor(t.id, 'dark') : t.id;
  const MODES: any[] = [['light', 'Light', Sun], ['dark', 'Dark', Moon], ['system', 'System', MonitorSmartphone]];
  const activeMode = mode === 'system' ? 'system' : current?.base;
  // a theme is previewed while the pointer is on it; closing the menu puts the chosen one back
  useEffect(() => { if (!open) applyTheme(theme); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    const off = (e: any) => !ref.current?.contains(e.target) && setOpen(false);
    window.addEventListener('pointerdown', off);
    return () => window.removeEventListener('pointerdown', off);
  }, [open]);
  return (
    <div className="bell" ref={ref}>
      <button className="icon-btn" title="Theme" aria-label="Theme" aria-expanded={open} onClick={() => setOpen((o) => !o)}><Palette size={19} /></button>
      {open && (
        <div className="bell-menu theme-menu" onMouseLeave={() => applyTheme(theme)}>
          <div className="bell-head">Appearance</div>
          <div className="mode-toggle" role="radiogroup" aria-label="Appearance">
            {MODES.map(([id, label, Icon]) => (
              <button key={id} role="radio" aria-checked={activeMode === id} className={'mode-opt' + (activeMode === id ? ' on' : '')}
                onClick={() => (id === 'system' ? setMode('system') : pickBase(id))}><Icon size={14} />{label}</button>
            ))}
          </div>
          {THEME_GROUPS.map((g): any[] => [g, shownList.filter((t) => t.group === g)]).filter(([, ts]) => ts.length).map(([g, ts]) => (
          <div key={g} className="theme-group" role="group" aria-label={g}>
            <div className="bell-sub">{g}</div>
            {ts.map((t: any) => (
              <button key={t.id} className={'theme-item' + (isOn(t) ? ' on' : '')} onClick={() => { setMode(''); setTheme(pick(t)); setOpen(false); }}
                onMouseEnter={() => applyTheme(pick(t))} onFocus={() => applyTheme(pick(t))}>
                <span className="swatch" style={{ background: t.trio ? `linear-gradient(135deg, ${t.trio[0]} 0 40%, ${t.trio[1]} 40% 72%, ${t.trio[2]} 72%)` : `linear-gradient(135deg, ${t.c.sidebar} 0 30%, ${t.c.surface} 30% 55%, ${t.c.primary} 55% 78%, ${t.c.primary2} 78%)`, borderColor: t.c.borderStrong }} />{/* 1.47: the theme's three colours */}
                <span className="grow">{t.name}<small className="muted"> · {t.inspired}</small></span>
                {t.base === 'dark' ? <Moon size={13} /> : <Sun size={13} />}
              </button>
            ))}
          </div>
          ))}
          <NavLink className="style-item" to="/appearance" onClick={() => setOpen(false)}><SlidersHorizontal size={14} /><span className="grow">Look and size<small className="muted"> · This device</small></span></NavLink>
        </div>
      )}
    </div>
  );
}
