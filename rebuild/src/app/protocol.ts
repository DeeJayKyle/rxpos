// Messages between the screens and the data worker
export interface Request { id: number; method: string; args: unknown[] }
export type Reply =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: { name: string; message: string } }
  | { id: 0; changed: true };
