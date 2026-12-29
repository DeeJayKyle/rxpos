// The menu's pages as [heading, [[path, label, permission, feature]…]], filled in by App.tsx from its NAV, so Settings →
// Menu can list them without importing the app (12 Dec 2026, the owner's request: an administrator hides pages).
export const MENU_PAGES: { group: string; items: [string, string, any, any][] }[] = [];
/** Pages an administrator may not hide: Settings (where they are shown again) */
export const ALWAYS_IN_MENU = ['/settings'];
/** The menu itself (App.tsx fills it in), for Settings → Menu → what each role sees */
export const MENU: { nav: any[]; fold: (groups: any, can: any) => any[] } = { nav: [], fold: () => [] };
