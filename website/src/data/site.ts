// Every fact the home page states, in one place, with where it was checked (the owner's rule: verify every number and
// feature claim). Keep these in step with src/pages/Welcome.jsx (CONTACT, PRICE_FROM), which the other site pages use.

/** The owner's number for calls and WhatsApp (Welcome.jsx CONTACT, 29 Nov 2026) */
export const PHONE = '+256 777 224809';
export const TEL = '+256777224809';
export const WHATSAPP = 'https://wa.me/256777224809?text=' + encodeURIComponent('Hello RxPOS, I would like a demo for my pharmacy.');
/** The starting price per year (Welcome.jsx PRICE_FROM, the owner's figure, 29 Nov 2026) */
export const PRICE_FROM = 'UGX 500,000';
/** What the price includes (Welcome.jsx PRICE_INCLUDES) */
export const PRICE_INCLUDES = ['Windows, Android and web apps', 'Your medicines loaded for you', 'Your team shown how to use it', 'Updates as they come out', 'Help by phone and WhatsApp'];
/** Medicines in the built-in Ugandan catalog: src/data/catalog.json has 9,710 rows (checked 3 Dec 2026) */
export const CATALOG = '9,700';

/** The app and the site's other pages (served by the POS app at rxposug.com/?app#/…: functions/_middleware.js) */
const app = (hash: string) => '/?app#/' + hash;
export const LINKS = {
  signIn: app('sign-in'),
  demo: app('learn/demo'),
  features: app('learn/features'),
  how: app('learn/how-it-works'),
  pricing: app('learn/pricing'),
  downloads: app('learn/downloads'),
  videos: app('learn/videos'),
  articles: app('learn/articles'),
  guide: app('learn/guide'),
  faq: app('learn/faq'),
  moving: app('learn/moving'),
};

/** Short clips recorded from the real app (public/videos, shown on the site's videos page too) */
export const CLIPS = {
  sale: { src: '/videos/make-a-sale.mp4', poster: '/videos/make-a-sale.jpg', secs: 19 },
  stock: { src: '/videos/stock-and-expiry.mp4', poster: '/videos/stock-and-expiry.jpg', secs: 11 },
  day: { src: '/videos/your-day-on-the-dashboard.mp4', poster: '/videos/your-day-on-the-dashboard.jpg', secs: 16 },
};
