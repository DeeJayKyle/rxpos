// Each person's table and tab layouts, and their phone's bottom buttons, on every device they sign in on (the owner's choice, 2026-11-26). A device keeps
// its layout in localStorage (src/device.ts: columns, sorts, tabs); this copies it to the person's own synced record
// prefs "u:<user id>" and takes theirs from it. The newest layout wins (layoutAt). The cloud lets a staff device write
// only its own person's record and sends that record to that person only (worker/policy.ts prefsRefused, dmHidden).
import { useEffect, useRef } from 'react';
import { deviceSettings, onDevice, setDevice } from './device.ts';
import { useStore, put } from './store.tsx';

const PARTS = ['columns', 'sorts', 'tabs'];
// 1.62: and the phone's bottom buttons (src/landing.ts chosenTabs). A record saved by an older version has no word of them: this device's stay.
const pick = (o: any) => ({ ...Object.fromEntries(PARTS.map((k) => [k, o?.[k] || {}])), bottomBar: o?.bottomBar || null });
const known = (rec: any, here: any) => (rec && !('bottomBar' in rec) ? { ...rec, bottomBar: here?.bottomBar } : rec);
const same = (a: any, rec: any) => JSON.stringify(pick(a)) === JSON.stringify(pick(known(rec, a)));
const empty = (o: any) => !o?.bottomBar && PARTS.every((k) => !Object.keys(o?.[k] || {}).length);

export function LayoutSync() {
  const { db, user, update } = useStore();
  const uidv = user?.id;
  const rec = uidv ? (db.prefs || []).find((r: any) => r.id === 'u:' + uidv) : null;
  const applying = useRef(false);
  const timer = useRef<any>(null);

  // a layout from another device (newer than this one's): show it here
  useEffect(() => {
    if (!uidv || !rec) return;
    const here = deviceSettings();
    if (same(here, rec)) return;
    if ((Number(here.layoutAt) || 0) > (Number(rec.layoutAt) || 0)) { update((d: any) => { put(d, 'prefs', { id: 'u:' + uidv, userId: uidv, ...pick(here), layoutAt: Number(here.layoutAt) }); }); return; }
    applying.current = true;
    setDevice({ ...pick(known(rec, here)), layoutAt: Number(rec.layoutAt) || Date.now() });
    applying.current = false;
    window.dispatchEvent(new Event('rxpos-layout'));
  }, [uidv, rec, update]);

  // a change on this device: keep it with the person (a moment after the last change, so a drag is one write)
  const recRef = useRef(rec); recRef.current = rec;
  useEffect(() => {
    if (!uidv) return undefined;
    const push = () => {
      const here = deviceSettings();
      const cur = recRef.current;
      if (cur && same(here, cur)) return;
      if (!cur && empty(here)) return;
      update((d: any) => { put(d, 'prefs', { id: 'u:' + uidv, userId: uidv, ...pick(here), layoutAt: Number(here.layoutAt) || Date.now() }); });
    };
    let last = JSON.stringify(pick(deviceSettings()));
    const off = onDevice((s: any) => {
      if (applying.current) { last = JSON.stringify(pick(s)); return; }
      const now = JSON.stringify(pick(s));
      if (now === last) return;
      last = now;
      setDevice({ layoutAt: Date.now() });
      clearTimeout(timer.current);
      timer.current = setTimeout(push, 1500);
    });
    // first sign-in here with a layout already made on this device and none kept yet
    if (!recRef.current && !empty(deviceSettings())) timer.current = setTimeout(push, 3000);
    return () => { off(); clearTimeout(timer.current); };
  }, [uidv, update]);
  return null;
}
