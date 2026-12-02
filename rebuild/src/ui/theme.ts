// The live app's 33 themes and their 24 dark twins (copied by scripts/export-themes.mjs), applied as the same CSS
// variables. Light/dark: a light theme's dark twin, or the default dark palette (src/themes.js DEFAULT_PALETTE).
import data from './themes.generated.json' with { type: 'json' };

export interface Theme { id: string; name: string; group: string; base: 'light' | 'dark'; twinOf: string | null; vars: Record<string, string> }

export const THEMES = data.themes as Theme[];
export const GROUPS = data.groups as string[];
export const DEFAULT = { light: 'mint-teal', dark: 'navy-teal' } as const;

/** Themes shown in the menu: the 33 named ones (twins are reached with the light/dark switch) */
export const PICKABLE = THEMES.filter((t) => !t.twinOf);

export function resolve(id: string, mode: 'light' | 'dark'): Theme {
  const t = THEMES.find((x) => x.id === id) ?? THEMES[0]!;
  if (t.base === mode) return t;
  if (mode === 'dark') return THEMES.find((x) => x.twinOf === t.id) ?? THEMES.find((x) => x.id === DEFAULT.dark) ?? t;
  return THEMES.find((x) => x.id === t.twinOf) ?? THEMES.find((x) => x.id === DEFAULT.light) ?? t;
}

export function apply(t: Theme): void {
  const root = document.documentElement;
  for (const [k, v] of Object.entries(t.vars)) root.style.setProperty(k, v);
  root.dataset['theme'] = t.base;
  root.style.colorScheme = t.base;
}
