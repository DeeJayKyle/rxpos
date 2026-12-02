// Messages between the screens and the data worker
export interface Request { id: number; method: string; args: unknown[] }
/** The worker asking the screen's side to protect or unprotect the device key with the platform (Windows DPAPI) */
export interface GuardAsk { guard: 'protect' | 'unprotect'; gid: number; value: string }
export interface GuardAnswer { gid: number; ok: boolean; value: string }
export type Reply =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: { name: string; message: string; needs?: string } }
  | { id: 0; changed: true }
  | GuardAsk;
