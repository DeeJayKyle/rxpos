// The screens' side of the data worker: call(method, ...args) and useQuery, which reads again whenever data changed.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Args, Method, Result } from './api.ts';
import type { GuardAnswer, Reply, Request } from './protocol.ts';

type Shell = { platform: string; protect(v: string): Promise<string>; unprotect(v: string): Promise<string> };
const shell = (globalThis as { rxposShell?: Shell }).rxposShell;

export class AppError extends Error {
  readonly needs: string | undefined;
  constructor(name: string, message: string, needs?: string) { super(message); this.name = name; this.needs = needs; }
}

let worker: Worker | undefined;
let seq = 0;
const waiting = new Map<number, { ok: (v: unknown) => void; fail: (e: Error) => void }>();
const listeners = new Set<() => void>();

function start(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<Reply>) => {
    const r = e.data;
    if ('guard' in r) {
      // the Windows shell protects the device key; the worker cannot reach it itself
      const f = r.guard === 'protect' ? shell!.protect : shell!.unprotect;
      f(r.value).then((value) => worker!.postMessage({ gid: r.gid, ok: true, value } satisfies GuardAnswer), (err: Error) => worker!.postMessage({ gid: r.gid, ok: false, value: err.message } satisfies GuardAnswer));
      return;
    }
    if ('changed' in r) { for (const l of listeners) l(); return; }
    const w = waiting.get(r.id);
    if (!w) return;
    waiting.delete(r.id);
    if (r.ok) w.ok(r.result); else w.fail(new AppError(r.error.name, r.error.message, r.error.needs));
  };
  return worker;
}

function send(method: string, args: unknown[]): Promise<unknown> {
  const w = start();
  const id = ++seq;
  return new Promise((ok, fail) => {
    waiting.set(id, { ok, fail });
    w.postMessage({ id, method, args } satisfies Request);
  });
}

export const call = <M extends Method>(method: M, ...args: Args<M>) => send(method, args) as Promise<Result<M>>;
export type Place = 'demo' | 'pharmacy';
export type Boot = { durable: boolean; demo: boolean; training: boolean; place: Place; linked: boolean };
export const system = {
  boot: (place: Place = 'demo') => send('boot', [place, shell?.platform ?? '']) as Promise<Boot>,
  /** open the other place's database (the demo or the pharmacy) */
  usePlace: (place: Place) => send('usePlace', [place]) as Promise<Boot>,
  /** connect this device to a pharmacy on a test cloud, signing in as its first person */
  connect: (url: string, tenant: string, email: string, password: string) => send('connect', [url, tenant, email, password]) as Promise<Result<'session'>>,
  /** sign in on a connected device: online when the cloud answers, else offline by the device rules */
  signInPassword: (email: string, password: string) => send('signInPassword', [email, password]) as Promise<Result<'session'>>,
  syncNow: () => send('syncNow', []),
  setTraining: (on: boolean) => send('setTraining', [on]) as Promise<Result<'session'>>,
  signIn: (userId: string, branchId?: string) => send('signIn', [userId, branchId]) as Promise<Result<'session'>>,
  signOut: () => send('signOut', []),
  switchBranch: (branchId: string) => send('switchBranch', [branchId]) as Promise<Result<'session'>>,
  resetDemo: () => send('resetDemo', []),
};
export const onChange = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

/** Read once, and again after any change */
export function useQuery<M extends Method>(method: M, ...args: Args<M>) {
  const [state, setState] = useState<{ data?: Result<M>; error?: Error; loading: boolean }>({ loading: true });
  const key = JSON.stringify(args);
  const live = useRef(true);
  const load = useCallback(() => {
    call(method, ...(JSON.parse(key) as Args<M>)).then(
      (data) => { if (live.current) setState({ data, loading: false }); },
      (error: Error) => { console.error(`${method}: ${error.message}`); if (live.current) setState({ error, loading: false }); },
    );
  }, [method, key]);
  useEffect(() => { live.current = true; load(); const off = onChange(load); return () => { live.current = false; off(); }; }, [load]);
  return { ...state, reload: load };
}
