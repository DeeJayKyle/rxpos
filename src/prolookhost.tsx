// The moving parts of the RxPos Pro look (styles/pro.css), in one place so the shell stays as it was. Each only sets a
// class, an attribute or a CSS variable; with the Clinic style the CSS ignores them.
//   • the top bar turns to frosted glass once the page scrolls (.shell.scrolled); the till gets its slim menu (.on-till)
//   • the open tab's underline glides to it (--tab-x / --tab-w on .hub-tabs)
//   • the avatar's ring: green when everything is sent, amber while records wait (data-sync)
//   • a menu count that goes up glows once (.count.bump)
//   • light and dark fade across (html.theme-fade for a moment)
//   • the time of day for the dashboard's greeting (data-daypart)
//   • the look schedule, dark at set hours, the look of the day, and a person's or role's look at sign-in
import { hoursOf } from './branchrules.ts';
import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useSyncState, useStore, dayOf } from './store.tsx';
import { toast } from './feedback.tsx';
import { daypart, darkNow, lookForUser, onLook, savedLook, scheduledTheme, applyLookAttrs } from './prolook.ts';
import { twinFor, themeById } from './themes.ts';

export function ProLookHost({ theme, setTheme, user, users, settings, allowed }: any) {
  const { pathname } = useLocation();
  const { pending = 0 } = useSyncState() || {};
  const root = document.documentElement;

  // corners and shapes, at start and when changed
  useEffect(() => { applyLookAttrs(); }, []);

  // the shell's own classes
  useEffect(() => {
    const shell = document.querySelector('.shell');
    shell?.classList.toggle('on-till', pathname.startsWith('/pos'));
    shell?.classList.remove('scrolled');
  }, [pathname]);
  useEffect(() => {
    let raf = 0;
    const on = (e: any) => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const t = e.target === document ? document.scrollingElement : e.target;
        if (!t || !(t === document.scrollingElement || t.classList?.contains('content') || t.classList?.contains('main'))) return;
        document.querySelector('.shell')?.classList.toggle('scrolled', (t.scrollTop || 0) > 8);
      });
    };
    document.addEventListener('scroll', on, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', on, { capture: true } as any);
  }, []);

  // phones: a row swiped opens it, and the search box stays in view (1.62); not in the first download
  useEffect(() => {
    if (!matchMedia('(pointer: coarse)').matches) return undefined;
    let off: any, gone = false;
    import('./phonetouch.ts').then((m) => { if (!gone) off = m.startPhoneTouch(); }).catch(() => {});
    return () => { gone = true; off?.(); };
  }, []);

  // the tab underline
  useEffect(() => {
    const place = () => {
      const nav = document.querySelector('.hub-tabs') as HTMLElement | null;
      const on = nav?.querySelector('.hub-tab.active') as HTMLElement | null;
      if (!nav || !on) return;
      nav.style.setProperty('--tab-x', on.offsetLeft + 'px');
      nav.style.setProperty('--tab-w', on.offsetWidth + 'px');
    };
    const t = setTimeout(place, 30);
    window.addEventListener('resize', place);
    return () => { clearTimeout(t); window.removeEventListener('resize', place); };
  }, [pathname]);

  // the sync ring
  useEffect(() => { root.dataset.sync = pending > 0 ? 'waiting' : 'ok'; }, [pending]); // eslint-disable-line react-hooks/exhaustive-deps

  // Windows app: a sale open and records waiting, on the taskbar and the tray's tip; the Pro title bar when chosen
  const waitingRef = useRef(0); waitingRef.current = pending;
  useEffect(() => {
    const sh = (window as any).rxposShell;
    if (!sh?.status) return;
    sh.proFrame?.().then((on: boolean) => { if (on && !sh.ownFrame) root.dataset.frame = 'pro'; }).catch(() => {});
    let last = '';
    const send = () => { const st = { sale: document.body.dataset.saleOpen === '1', waiting: waitingRef.current }; const k = JSON.stringify(st); if (k !== last) { last = k; sh.status(st); } };
    send();
    const id = setInterval(send, 2000);
    return () => clearInterval(id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // menu counts that go up glow once; light / dark fades across
  useEffect(() => {
    const seen = new WeakMap<Element, number>();
    const mo = new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'attributes' && m.target === root && m.attributeName === 'data-theme') {
          root.classList.add('theme-fade');
          setTimeout(() => root.classList.remove('theme-fade'), 420);
        }
      }
      document.querySelectorAll('.sidebar .count').forEach((el) => {
        const n = Number(el.textContent) || 0, was = seen.get(el);
        if (was != null && n > was) { el.classList.remove('bump'); void (el as HTMLElement).offsetWidth; el.classList.add('bump'); }
        seen.set(el, n);
      });
    });
    mo.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    const side = document.querySelector('.sidebar');
    if (side) mo.observe(side, { subtree: true, childList: true, characterData: true });
    return () => mo.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // the time of day, the look schedule and dark at set hours (checked each minute)
  const before = useRef<string>('');
  const latest = useRef({ theme, setTheme, allowed });
  latest.current = { theme, setTheme, allowed };
  useEffect(() => {
    const tick = () => {
      const now = new Date(), p = savedLook();
      root.dataset.daypart = daypart(now);
      const { theme: cur, setTheme: set, allowed: list } = latest.current;
      const light = (list || []).filter((t: any) => t.base === 'light').map((t: any) => t.id);
      let want = scheduledTheme(p, now, light) || '';
      const dark = darkNow(p, now);
      if (p.darkHours.on) {
        const base = want || before.current || cur;
        want = dark ? (twinFor(base, 'dark') || base) : (themeById(base).base === 'dark' ? (twinFor(base, 'light') || base) : base);
      }
      if (!p.darkHours.on && !p.schedule.on && !p.themeOfDay) return;
      if (!before.current) before.current = cur;
      if (want && want !== cur) set(want);
    };
    tick();
    const id = setInterval(tick, 60_000);
    const off = onLook(() => tick());
    return () => { clearInterval(id); off(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // a person's own look, or their role's: when they sign in, and when it changes on another device. It is on their staff
  // record (the sign-in's own copy of the person has no look).
  const lastLook = useRef('');
  const me = user?.id ? (users || []).find((u: any) => u.id === user.id) : null;
  const want = me ? lookForUser(me, settings) : '';
  useEffect(() => {
    if (!me) return;
    const key = me.id + '|' + want;
    if (lastLook.current === key) return;
    lastLook.current = key;
    if (want && want !== theme) setTheme(want);
  }, [me?.id, want]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** A thin line across the top of the window while a page loads (styles/pro.css) */
export const BusyLine = () => <div className="pro-busy" role="presentation" />;

/** Closing-time reminder (30 minutes before the pharmacy's closing time) and yesterday's takings once a day at sign-in,
 *  for those who may see the sales (both from RxPos Pro). Only toasts: nothing is saved. */
export function DayNotes() {
  const { db, user, can, fmt, branchId } = useStore() as any;
  const navigate = useNavigate();
  const closing = hoursOf(db?.settings, branchId).close; // this branch's closing time (1.46), else the pharmacy's
  const nav = useRef(navigate); nav.current = navigate;
  useEffect(() => {
    if (!user?.id || !/^\d\d:\d\d$/.test(closing)) return;
    const tick = () => {
      const d = new Date(), [h, m] = closing.split(':').map(Number);
      const left = h * 60 + m - (d.getHours() * 60 + d.getMinutes());
      const k = 'rxpos-closing-' + d.toDateString();
      if (left > 30 || left < 0 || sessionStorage.getItem(k)) return;
      sessionStorage.setItem(k, '1');
      toast(`Closing at ${closing}: time to count the cash and close the shift`, 'info', { action: { label: 'Close my shift', run: () => nav.current('/shifts', { state: { close: true } }) } });
    };
    tick();
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, [user?.id, closing]);
  useEffect(() => {
    if (!user?.id || !can?.('dashboard.sales')) return;
    const y = new Date(Date.now() - 864e5), key = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, '0')}-${String(y.getDate()).padStart(2, '0')}`;
    const k = `rxpos-yesterday-${user.id}-${key}`;
    try { if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, '1'); } catch { return; }
    const ys = (db.sales || []).filter((s: any) => s.status !== 'refunded' && !s.returnOf && (s.branchId || 'main') === branchId && dayOf(s.date) === key);
    if (!ys.length) return;
    const t = setTimeout(() => toast(`Yesterday: ${ys.length} sale${ys.length === 1 ? '' : 's'}, ${fmt(ys.reduce((a: any, s: any) => a + (Number(s.total) || 0), 0))}`, 'info'), 1200);
    return () => clearTimeout(t);
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
