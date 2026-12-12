// When the website's front page shows instead of the app (src/pages/Welcome.tsx). Kept apart from that page so the
// app's first download doesn't carry the website (1.42, review item 28: Welcome and Learn load only when shown).
import { isWeb, pharmacySlugFromUrl } from './platform.ts';

/** The website shows on the live site's home address only (tests and other hosts keep opening on sign-in, unless
 *  a test sets this tab's flag) */
export function showsWelcome(loc = typeof location === 'undefined' ? null : location, flag = () => { try { return sessionStorage.getItem('rxpos-test-welcome') === '1'; } catch { return false; } }) {
  if (!isWeb || !loc) return false;
  if (pharmacySlugFromUrl()) return false;
  const home = /^(www\.)?rxposug\.com$/.test(loc.hostname) || flag();
  return home && (loc.hash === '' || loc.hash === '#' || loc.hash === '#/' || loc.hash.startsWith('#/learn'));
}

/** Is the home page the website (website/, at rxposug.com/)? On the live site only, so tests and other hosts keep this
 *  page's own home. */
export function siteHomeIsWebsite(loc = typeof location === 'undefined' ? null : location) {
  return !!loc && isWeb && /^(www\.)?rxposug\.com$/.test(loc.hostname) && !pharmacySlugFromUrl();
}
