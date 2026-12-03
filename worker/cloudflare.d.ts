// Cloudflare's own runtime API that the cloud code uses, beyond the web standard (types only: nothing here runs).
// The bindings (D1 database, KV, Durable Objects, R2) reach the code through `env`, typed `any` as before.
// A script file (no import or export), so everything here is global.

declare module 'cloudflare:workers' {
  /** A Durable Object: this.ctx is its state (storage, WebSockets), this.env the bindings */
  export class DurableObject {
    ctx: any;
    env: any;
    constructor(ctx: any, env: any);
  }
}

/** A connected pair of WebSockets: [client, server] (worker/live.ts) */
declare const WebSocketPair: { new (): { 0: WebSocket; 1: WebSocket } };
/** An automatic ping/pong answer that does not wake the Durable Object (worker/live.ts) */
declare const WebSocketRequestResponsePair: { new (request: string, response: string): any };
interface CacheStorage { readonly default: Cache }
interface SubtleCrypto { timingSafeEqual(a: ArrayBuffer | ArrayBufferView, b: ArrayBuffer | ArrayBufferView): boolean }
interface ResponseInit { webSocket?: WebSocket | null; encodeBody?: 'automatic' | 'manual' }
interface RequestInit { cf?: Record<string, any> }
interface WebSocket { serializeAttachment(value: any): void; deserializeAttachment(): any }
interface RTCIceServer { username?: string; credential?: string }
