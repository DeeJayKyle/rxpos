// Appearance (2026-12 audit: how RxPOS looks was spread over This device, the theme menu and the till options): colours,
// style, text size, menus, dates and amounts for the phone, tablet or PC in front of you, on one page. Nothing here is shared.
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Banknote, CalendarDays, Contrast, Monitor, MonitorSmartphone, MousePointerClick, Palette, PanelLeft, PanelTop, RotateCw, Rows3, Smartphone, ZoomIn, SlidersHorizontal, ChevronDown } from 'lucide-react';
import { useStore } from '../store.tsx';
import { DATE_FORMATS } from '../dateformat.ts';
import { allowedThemes, savedMode, savedTheme, twinFor, themeById } from '../themes.ts';
import { deviceSettings, setDevice, onDevice, canSwitchView, canRotate } from '../device.ts';
import { isElectron } from '../platform.ts';
import { BAR_CHOICES } from '../landing.ts';
import ProLookCard from '../components/ProLookCard.tsx';
import { Choice, ToggleRow, useFindSetting } from '../components/SettingsKit.tsx';

const setTheme = (id: string) => dispatchEvent(new CustomEvent('rxpos-set-theme', { detail: id }));

export default function Appearance() {
  const [d, setD] = useState(deviceSettings);
  useEffect(() => onDevice(setD), []);
  const askBar = useLocation().state?.bar; // from "Choose the buttons at the bottom" in More
  useEffect(() => {
    if (!askBar) return undefined;
    // the folded part opens with a short animation, so it is scrolled to after that
    document.querySelector('.bar-pick')?.closest('details')?.setAttribute('open', '');
    const t = setTimeout(() => document.querySelector('.bar-pick')?.scrollIntoView({ block: 'center' }), 600);
    return () => clearTimeout(t);
  }, [askBar]);
  const { db, can } = useStore();
  // the colours in use, whoever changed them (this page, the palette button, a look for the time of day)
  const [theme, setNow] = useState(savedTheme);
  const [mode, setMode] = useState(savedMode);
  useEffect(() => {
    const read = () => { setNow(savedTheme()); setMode(savedMode()); };
    const seen = new MutationObserver(() => setTimeout(read, 0));
    seen.observe(document.documentElement, { attributes: true, attributeFilter: ['data-palette', 'data-theme'] });
    return () => seen.disconnect();
  }, []);
  const colours = allowedThemes(db.license?.[0]?.branding).filter((t: any) => !t.twinOf && t.id !== 'high-contrast');
  const pickColour = (id: string) => {
    const dark = id !== 'system' && id !== 'mint-teal' && themeById(theme)?.base === 'dark' && twinFor(id, 'dark'); // stays dark where the colours have a dark version; the one named Light is always light
    setTheme(dark || id); setMode(id === 'system' ? 'system' : '');
  };
  const hc = theme === 'high-contrast';
  const setHighContrast = (on: boolean) => {
    const back = (() => { try { return localStorage.getItem('rxpos-theme-before-hc') || ''; } catch { return ''; } })();
    if (on) { try { localStorage.setItem('rxpos-theme-before-hc', savedTheme()); } catch { /* storage blocked */ } }
    setTheme(on ? 'high-contrast' : back && back !== 'high-contrast' ? back : 'pro');
  };
  useFindSetting(true);
  return (
    <div className="page device-page appearance-page bento-page">
      <div className="page-head"><div><h1>Appearance</h1><div className="sub">On this device only</div></div></div>
      <div className="grid-2">
        <section className="card look-card">
          <h3><Palette size={18} />Look</h3>
          <p className="muted small">The palette button in the top bar has the same colours, with a preview.</p>
          <p className="small sub-label">Colours</p>
          <Choice label="Colours" value={mode === 'system' ? 'system' : theme.replace(/-dark$/, '')} onChange={pickColour} options={[...colours.map((t: any) => [t.id, t.name]), ['system', 'As this device (light or dark)']]} />
          <ToggleRow icon={Contrast} label="High contrast" desc="Black words on white with strong borders: easiest to read in bright light" checked={hc} onChange={setHighContrast} />
        </section>
        <section className="card">
          <h3><ZoomIn size={18} />Text size</h3>
          {/* E2: four sizes at a tap, the slider for anything between */}
          <div className="seg text-size-presets mt-3" role="radiogroup" aria-label="Text size">
            {[[0.9, 'Small'], [1, 'Normal'], [1.15, 'Large'], [1.3, 'Extra large']].map(([z, l]: any) => <button key={l} type="button" role="radio" aria-checked={Math.abs(d.zoom - z) < 0.001} className={Math.abs(d.zoom - z) < 0.001 ? 'on' : ''} onClick={() => setDevice({ zoom: z })}>{l}<small> {Math.round(z * 100)}%</small></button>)}
          </div>
          {isElectron && <p className="muted small">Ctrl + and Ctrl − change this size too, Ctrl 0 goes back to Normal.</p>}
          <label className="field mt-3"><span><ZoomIn size={14} /> Text and button size · {Math.round(d.zoom * 100)}%</span>
            <input type="range" min="0.8" max="1.6" step="0.05" value={d.zoom} onChange={(e) => setDevice({ zoom: Number(e.target.value) })} /></label>
          {d.zoom !== 1 && <button className="link-btn small" onClick={() => setDevice({ zoom: 1 })}>Back to 100%</button>}
        </section>
        <section className="card">
          <h3><CalendarDays size={18} />Dates</h3>
          <p className="muted small">How dates are typed and shown in Add Stock and when correcting deliveries on this device. An expiry can also be typed as month and year (06/2028 = 30 June 2028).</p>
          <Choice label="Date format" value={d.dateFormat || 'dmy'} onChange={(dateFormat: any) => setDevice({ dateFormat })} options={DATE_FORMATS.map(([k, label]) => [k, label])} />
          <ToggleRow icon={CalendarDays} label="Today and Yesterday in lists" desc="Sales, deliveries, expenses and other lists say Today, Yesterday or Tomorrow instead of the date (point at it for the full date). Printouts and downloads keep the full date." checked={typeof d.friendlyDates === 'boolean' ? d.friendlyDates : true} onChange={(friendlyDates: any) => setDevice({ friendlyDates })} />
        </section>
      </div>
      <details className="more-choices">
        <summary><SlidersHorizontal size={17} />More choices<small className="muted">Layout, menus, tiles, amounts</small><ChevronDown size={18} className="fold-chev" aria-hidden="true" /></summary>
        <div className="grid-2">
        <section className="card look-card">
          <h3><Palette size={18} />More looks</h3>
          <ToggleRow icon={Rows3} label="Compact" desc="Shorter rows in tables and a tighter till: more on the screen (also in the till options)" checked={!!d.compactTables} onChange={(v: any) => setDevice({ compactTables: v })} />
          <ProLookCard />
          <Choice label="Pages and buttons" value={d.colours === 'theme' ? 'theme' : 'meaning'} onChange={(colours: any) => setDevice({ colours })} options={[['meaning', 'Colour coded'], ['theme', 'Theme colours only']]} />
          <Choice label="Dashboard tiles" value={d.dashTiles === 'calm' ? 'calm' : 'bold'} onChange={(dashTiles: any) => setDevice({ dashTiles })} options={[['bold', 'Colour (solid colours)'], ['calm', 'Calm (white, a colour edge)']]} />
        </section>
        <section className="card">
          <h3><MonitorSmartphone size={18} />Screen</h3>
          {canSwitchView && <>
            <p className="muted small">Desktop view shows the full PC layout. Pinch or double-tap to read the small print.</p>
            <Choice label="Layout" value={d.view} onChange={(view: any) => setDevice({ view })} options={[['auto', 'Automatic', MonitorSmartphone], ['phone', 'Phone view', Smartphone], ['desktop', 'Desktop view', Monitor]]} />
          </>}
          {/* F8: the four pages of the phone's bottom bar (Sell in the middle, More always last) */}
          <fieldset className="bar-pick mt-3">
            <legend className="small"><strong>Phone bottom bar</strong> <span className="muted">· four pages, two either side of Sell; More is always last. They follow you to every phone you sign in on</span></legend>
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
          {canSwitchView && <ToggleRow icon={MousePointerClick} label="Double-tap to zoom" desc="On an empty spot, and again to zoom out" checked={d.doubleTap} onChange={(v: any) => setDevice({ doubleTap: v })} />}
          {canRotate && <>
            <p className="small sub-label"><RotateCw size={14} /> Rotation</p>
            <Choice label="Rotation" value={d.rotation} onChange={(rotation: any) => setDevice({ rotation })} options={[['auto', 'Turns with the phone'], ['portrait', 'Stay upright'], ['landscape', 'Stay sideways']]} />
          </>}
        </section>
        <section className="card">
          <h3><PanelLeft size={18} />Navigation</h3>
          <p className="muted small">How the pages are listed on wide screens. Phones and tablets always use the floating bar at the bottom, and More opens every page.</p>
          <Choice label="Navigation" value={d.navStyle || 'sidebar'} onChange={(navStyle: any) => setDevice({ navStyle })} options={[['sidebar', 'Sidebar', PanelLeft], ['top', 'Top bar', PanelTop]]} />
          {/* 1.46: the side menu light or dark, whatever the theme (Theme: as the theme has it) */}
          <p className="small sub-label mt-3">Top bar</p>
          <Choice label="Top bar" value={d.topbar === 'classic' ? 'classic' : 'centred'} onChange={(topbar: any) => setDevice({ topbar })} options={[['centred', 'Search in the middle'], ['classic', 'Search on the left (as before)']]} />
          <ToggleRow icon={PanelLeft} label="Names under the icons" desc="When the side menu is folded to icons, a small name under each one (as beside the till)" checked={d.railLabels !== false} onChange={(railLabels: any) => setDevice({ railLabels })} />
          <p className="small sub-label mt-3">Side menu colour</p>
          <Choice label="Side menu colour" value={d.sideTone || 'theme'} onChange={(sideTone: any) => setDevice({ sideTone })} options={[['theme', 'As the theme'], ['light', 'Light'], ['dark', 'Dark']]} />
        </section>
        <section className="card">
          <h3><Banknote size={18} />Amounts</h3>
          <p className="muted small">How amounts are shown on the dashboard's figure cards on this device. Receipts, reports and lists always show the whole amount.</p>
          <Choice label="Amounts on the dashboard" value={d.amountStyle || 'full'} onChange={(amountStyle: any) => setDevice({ amountStyle })} options={[['full', 'Whole (UGX 152,000)'], ['short', 'Short (UGX 152K)']]} />
        </section>
      </div>
      </details>
    </div>
  );
}
