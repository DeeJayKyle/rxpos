// The RxPos Pro look's own choices on this device (15 Dec 2026, the owner's choice), kept with the other appearance
// preferences (webpolicy PREFS): the corners (Soft or Crisp), shapes beside colours for colour-blind staff, a look for
// morning / afternoon / evening, dark at set hours, and a different allowed look each day. Pure helpers, so they can be
// checked (tests/unit-prolook.mjs); App applies them. A person's own look and a role's look live in the pharmacy's
// settings (users[].look, settings.lookByRole) so they follow the person to any till.

const KEY = 'rxpos-pro-look';
export const LOOK_DEFAULTS = {
  corners: 'soft' as 'soft' | 'crisp',
  shapes: false,
  schedule: { on: false, morning: '', afternoon: '', evening: '' },
  darkHours: { on: false, from: '19:00', to: '07:00' },
  themeOfDay: false,
  nightTill: false,
};
export type LookPrefs = typeof LOOK_DEFAULTS;

export function savedLook(): LookPrefs {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) as string) || {};
    return { ...LOOK_DEFAULTS, ...v, schedule: { ...LOOK_DEFAULTS.schedule, ...v.schedule }, darkHours: { ...LOOK_DEFAULTS.darkHours, ...v.darkHours } };
  } catch { return { ...LOOK_DEFAULTS }; }
}
const listeners = new Set<(p: LookPrefs) => void>();
export function onLook(fn: (p: LookPrefs) => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
export function saveLook(patch: Partial<LookPrefs>) {
  const next = { ...savedLook(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage blocked */ }
  applyLookAttrs(next);
  listeners.forEach((f) => f(next));
  return next;
}
/** Corners and shapes as attributes on <html> (styles/pro.css) */
export function applyLookAttrs(p: LookPrefs = savedLook()) {
  const root = document.documentElement;
  if (p.corners === 'crisp') root.dataset.corners = 'crisp'; else delete root.dataset.corners;
  if (p.shapes) root.dataset.shapes = '1'; else delete root.dataset.shapes;
}

/** Morning before 12:00, afternoon before 17:00, then evening */
export const daypart = (d: Date) => (d.getHours() < 12 ? 'morning' : d.getHours() < 17 ? 'afternoon' : 'evening');
const mins = (hhmm: string) => { const [h, m] = String(hhmm || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
/** Whether [d] falls between two clock times (an evening-to-morning span runs over midnight) */
export function inHours(d: Date, from: string, to: string) {
  const n = d.getHours() * 60 + d.getMinutes(), a = mins(from), b = mins(to);
  if (a === b) return false;
  return a < b ? n >= a && n < b : n >= a || n < b;
}
const dayOfYear = (d: Date) => Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 0)) / 864e5);

/** The look this device's schedule asks for now ('' when nothing does): a look for the time of day, else the look of
 *  the day (one of the allowed light looks, a new one each day). Dark at set hours is applied on top (darkNow). */
export function scheduledTheme(p: LookPrefs, now: Date, allowedLight: string[]): string {
  if (p.schedule.on) { const t = (p.schedule as any)[daypart(now)]; if (t) return t; }
  if (p.themeOfDay && allowedLight.length) return allowedLight[dayOfYear(now) % allowedLight.length];
  return '';
}
/** Whether dark at set hours says dark now */
export const darkNow = (p: LookPrefs, now: Date) => !!p.darkHours.on && inHours(now, p.darkHours.from, p.darkHours.to);

/** The look a person starts on when they sign in: their own saved look, else their role's look, else '' (the device's) */
export function lookForUser(user: any, settings: any): string {
  return user?.look?.theme || settings?.lookByRole?.[String(user?.role || '').split('+')[0].toLowerCase()] || '';
}

/** A person's own soft colour, the same everywhere (sales, chat, shifts, sign-in): a hue from their name */
export function staffHue(name: string) {
  let h = 0;
  for (const ch of String(name || '?')) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}
export const staffColours = (name: string) => { const h = staffHue(name); return { background: `hsl(${h} 70% 92%)`, color: `hsl(${h} 55% 28%)` }; };

/** A soft colour for each medicine form (tablets blue, syrups orange …), for the small dot beside a medicine */
const FORMS: [RegExp, string][] = [
  [/tab|caplet/i, '#2563eb'], [/caps/i, '#7c3aed'], [/syr|susp|solution|liquid|mixture|drops?/i, '#ea580c'],
  [/inj|vial|amp|infus/i, '#dc2626'], [/cream|oint|gel|lotion/i, '#db2777'], [/inhal|spray|nebul/i, '#0891b2'],
  [/sachet|powder|granul/i, '#ca8a04'], [/pess|supp/i, '#65a30d'],
];
export const formColour = (form: string) => FORMS.find(([r]) => r.test(String(form || '')))?.[1] || '';
