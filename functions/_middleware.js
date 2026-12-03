// RxPOS lives at https://rxposug.com.
// - Cloudflare's free address for this site (rxpos.pages.dev, and the *.rxpos.pages.dev copies of each deployment)
//   sends people there permanently; /api keeps working on the old address so devices that haven't installed the new
//   release yet keep syncing until they do. The preview of the next site (web-preview.rxpos.pages.dev) is the one
//   exception, so it can be checked before it goes live.
// - WEB_APP below picks the app the site opens. With 'classic' (now) the home page and pharmacies' addresses open the
//   classic app (React) and the new app's page addresses go to the home page. With 'new':
// - The site is the RxPOS app (Flutter, its files under /app/): the home page and the app's own pages
//   (/pos, /inventory, …) open it. Everything else is served as before: the classic app's files at the root (the
//   installed classic apps update from them), the classic app itself at /classic/ and its owner console (/owner sends you to /classic/#/owner). A
//   pharmacy's own address (rxposug.com/<pharmacy>, as bookmarked from the classic app) opens the new app too.
import { FLUTTER_ROUTES } from './flutter-routes.js';

// Which app the website opens: 'classic' (React) or 'new' (Flutter). The owner's choice (2026-11-22, and 2026-11-25: the
// Flutter app is retired, archive/README.md): React. The cloud tells every pharmacy 'classic' too. The web version
// stays on React. Flutter's files stay at /app/, so work left unsent in a browser that used it can still go up.
export const WEB_APP = 'classic';

const HOME = 'https://rxposug.com';
export const OWNER_CONSOLE = '/classic/#/owner';
const APP = new Set(FLUTTER_ROUTES);
/** The app's own address (the website is the home page): rxposug.com/?app, its pages after the # as before */
export const APP_HOME = '/?app';

/**
 * rxposug.com/ (the owner's brief, 3 Dec 2026): the public website (website/, built into /site/) for a visitor, and
 * the classic app at /?app. The website sends anyone using the app in that tab (a reload, an old #/ link) straight to
 * /?app before it draws (website/src/layouts/Base.astro). If the website's page is missing, the app opens as before.
 */
async function siteHome(url, env, next) {
  if (url.searchParams.has('app')) return next();
  const page = await env.ASSETS.fetch(new URL('/site/', url));
  if (!page.ok) return next();
  return new Response(page.body, { status: 200, headers: page.headers });
}

export async function onRequest({ request, next, env }) {
  const url = new URL(request.url);
  const preview = /^web-preview\.rxpos\.pages\.dev$/.test(url.hostname);
  if (!preview && /(^|\.)rxpos\.pages\.dev$/.test(url.hostname) && !url.pathname.startsWith('/api/')) {
    return Response.redirect(HOME + url.pathname + url.search, 301);
  }
  // the classic app's own page, by name: the installed classic Windows app downloads it when it updates (Pages would
  // otherwise redirect /index.html to /, which is now the new app)
  if ((request.method === 'GET' || request.method === 'HEAD') && url.pathname === '/index.html') {
    const page = await env.ASSETS.fetch(new URL('/', url));
    return new Response(request.method === 'HEAD' ? null : page.body, { status: page.status, headers: page.headers });
  }
  // the owner console is a page of the classic app: rxposug.com/owner is the easy address to remember
  if (url.pathname === '/owner' || url.pathname === '/owner/') return Response.redirect(url.origin + OWNER_CONSOLE, 302);
  if (WEB_APP === 'classic' && request.method === 'GET' && isAppPage(url.pathname)) {
    // the home page is the classic app's own page; a pharmacy's address serves it too (it reads the pharmacy from the
    // address); the new app's page addresses (/pos, /inventory/…) go to the home page, the classic app's pages being
    // after the # (#/pos)
    if (url.pathname === '/') return siteHome(url, env, next);
    if (!pharmacyAddress(url.pathname)) return Response.redirect(url.origin + APP_HOME, 302);
    const page = await env.ASSETS.fetch(new URL('/', url));
    return new Response(page.body, { status: 200, headers: page.headers });
  }
  if (request.method === 'GET' && isAppPage(url.pathname)) {
    // a pharmacy the owner keeps on the classic app (owner console → "New RxPOS app on the web" off): its address opens
    // the classic app, which reads the pharmacy from the address
    const slug = pharmacyAddress(url.pathname);
    if (slug && (await webAppFor(slug)) === 'classic') {
      const page = await env.ASSETS.fetch(new URL('/', url));
      return new Response(page.body, { status: 200, headers: page.headers });
    }
    const page = await env.ASSETS.fetch(new URL('/app/index.html', url));
    return new Response(page.body, { status: 200, headers: page.headers });
  }
  const res = await next();
  return missingFile(url.pathname, res) ? notFound() : res;
}

/** A file the site does not have: Pages answers any unknown address with the app's page (200, text/html). For a file
 * under /assets/ that page also carries "keep for a year" (_headers), so Cloudflare kept the page in place of the
 * script. That is how 1.21.0's deploy check found 9 of its scripts "changed": it asked for them seconds after the
 * deploy, before every Cloudflare location had the new files, and the location it asked kept the page for a year. A
 * Windows till asking there would refuse the update. A missing file is now a 404 that nothing keeps. */
export function missingFile(path, res) {
  return /\.[a-z0-9]+$/i.test(path) && !/\.html?$/i.test(path) && /^text\/html/i.test(res.headers.get('content-type') || '');
}
const notFound = () => new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store, no-transform' } });

// Not pharmacy addresses: the site's own folders and names the cloud never gives a pharmacy (worker RESERVED)
const NOT_PHARMACY = new Set(['api', 'site', 'owner', 'assets', 'app', 'classic', 'updates', 'functions', 'index', 'sw', 'manifest', 'favicon', 'admin', 'login', 'www']);
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

/** The home page, an address starting with one of the app's pages, or a pharmacy's own address (/<pharmacy>, with or
 * without a trailing slash); never a file (no extension). */
export function isAppPage(path) {
  if (path === '/') return true;
  if (/\.[a-z0-9]+$/i.test(path)) return false;
  return APP.has(path.split('/')[1] || '') || pharmacyAddress(path) !== '';
}

/** The pharmacy in a pharmacy's own address (/<pharmacy> or /<pharmacy>/), else '' */
export function pharmacyAddress(path) {
  if (/\.[a-z0-9]+$/i.test(path)) return '';
  const parts = path.split('/').filter(Boolean);
  const first = parts[0] || '';
  return parts.length === 1 && SLUG.test(first) && !NOT_PHARMACY.has(first) && !APP.has(first) ? first : '';
}

const API = 'https://api.rxposug.com';
/** Which web app a pharmacy uses ('new' or 'classic'), from the cloud's public lookup, kept for a minute. Anything
 * unexpected (no such pharmacy, the cloud out of reach) opens the new app, whose sign-in says what is wrong. */
export async function webAppFor(slug, fetcher = fetch) {
  const cache = globalThis.caches?.default;
  const key = `${API}/api/pharmacy/${slug}`;
  try {
    let r = cache ? await cache.match(key) : undefined;
    if (!r) {
      r = await fetcher(key, { signal: AbortSignal.timeout(4000) });
      if (cache && r.ok) await cache.put(key, new Response(await r.clone().text(), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=60' } }));
    }
    return r.ok && (await r.json()).app === 'classic' ? 'classic' : 'new';
  } catch {
    return 'new';
  }
}
