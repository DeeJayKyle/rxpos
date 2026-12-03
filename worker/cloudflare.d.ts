// Cloudflare's own runtime API that the cloud code uses, beyond the web standard (types only: nothing here runs).
// The bindings (D1 database, KV, Durable Objects, R2) reach the code through `env`, typed `any` as before.
declare module 'cloudflare:workers' {
  export class DurableObject {
    ctx: any;
    env: any;
    constructor(ctx: any, env: any);
  }
}

declare global {
  /** A connected pair of WebSockets: [client, server] (worker/live.ts) */
  const WebSocketPair: { new (): { 0: WebSocket; 1: WebSocket } & WebSocket[] };
  /** An automatic ping/pong answer that does not wake the Durable Object (worker/live.ts) */
  const WebSocketRequestResponsePair: { new (request: string, response: string): any };
  interface CacheStorage { readonly default: Cache }
  interface SubtleCrypto { timingSafeEqual(a: ArrayBuffer | ArrayBufferView, b: ArrayBuffer | ArrayBufferView): boolean }
  interface ResponseInit { webSocket?: WebSocket | null }
}

export {};
