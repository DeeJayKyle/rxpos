// 1.62, phones only (loaded when the screen is narrow and touched: src/prolookhost.tsx).
// 1. A row of a list swiped left opens it (its View or Edit button); swiped right, its second one (Edit) where it has two.
//    Only those two kinds of button (data-act view and change) are ever pressed this way, never one that saves, sells,
//    sends or removes. Customers and sales keep their own left swipe (Call and WhatsApp; Print and Refund): there a
//    right swipe opens the row.
// 2. A page's search box stays under the top bar while its list scrolls (styles/phone.css .stick).
const SMALL = 760, GO = 72, EDGE = 28; // px: the widest phone screen, how far a swipe must go, where Android's own Back starts
let swipe: any = null;

/** What a swipe on this row would press: [left, right] */
export function rowActions(tr: HTMLElement): (HTMLElement | undefined)[] {
  const b = [...tr.querySelectorAll<HTMLButtonElement>('td.actions [data-act]')].filter((x) => /^(view|change)$/.test(x.dataset.act || '') && !x.disabled && x.offsetWidth > 0);
  return tr.hasAttribute('data-swipes') ? [undefined, b[0]] : [b[0], b[1]];
}
const label = (b: HTMLElement) => (b.textContent || b.getAttribute('aria-label') || '').trim();
const reset = () => {
  if (!swipe) return;
  const { tr } = swipe; swipe = null;
  tr.style.transform = ''; tr.classList.remove('swiping'); delete tr.dataset.swipeTo; delete tr.dataset.swipeSide;
};
const start = (e: TouchEvent) => {
  reset();
  if (window.innerWidth > SMALL || e.touches.length !== 1) return;
  const t = e.touches[0], el = e.target as HTMLElement;
  const tr = el.closest?.<HTMLElement>('table.phone-rows tbody tr');
  if (!tr || t.clientX < EDGE || t.clientX > window.innerWidth - EDGE || el.closest('input:not([type=checkbox]), select, textarea, .modal') || tr.hasAttribute('data-swiped')) return;
  const acts = rowActions(tr);
  if (acts[0] || acts[1]) swipe = { tr, acts, x: t.clientX, y: t.clientY, dx: 0, on: false };
};
const move = (e: TouchEvent) => {
  if (!swipe) return;
  const t = e.touches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
  if (!swipe.on) {
    if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) { reset(); return; } // a scroll
    if (Math.abs(dx) < 12) return;
    swipe.on = true;
  }
  const b = swipe.acts[dx < 0 ? 0 : 1];
  swipe.dx = b ? dx : 0;
  swipe.tr.classList.toggle('swiping', !!b);
  swipe.tr.style.transform = b ? `translateX(${Math.max(-110, Math.min(110, dx))}px)` : '';
  if (b) { swipe.tr.dataset.swipeTo = label(b); swipe.tr.dataset.swipeSide = dx < 0 ? 'left' : 'right'; }
};
const end = () => {
  const s = swipe; reset();
  if (s?.on && Math.abs(s.dx) >= GO) s.acts[s.dx < 0 ? 0 : 1]?.click();
};

const SEARCH = 'input.search, input[type=search], input[placeholder^=Search]';
/** Where the page's head stops, so that its search line is what stays under the top bar */
const stick = () => {
  const small = window.innerWidth <= SMALL, bar = document.querySelector<HTMLElement>('.shell .topbar');
  const box = document.querySelector<HTMLElement>('.shell .page > .page-head')?.querySelector<HTMLElement>(SEARCH) || document.querySelector<HTMLElement>('.shell .pos-products .search-row');
  const head = box?.closest<HTMLElement>('.page-head') || box;
  if (!head || !box || !bar) return;
  head.classList.toggle('stick', small);
  if (small) head.style.top = Math.round(bar.offsetHeight - (box.getBoundingClientRect().top - head.getBoundingClientRect().top) + (box === head ? 0 : 8)) + 'px';
};

export function startPhoneTouch() {
  let raf = 0;
  const onScroll = () => { raf ||= requestAnimationFrame(() => { raf = 0; stick(); }); };
  const o = { passive: true } as const;
  document.addEventListener('touchstart', start, o); document.addEventListener('touchmove', move, o);
  document.addEventListener('touchend', end, o); document.addEventListener('touchcancel', reset, o);
  document.addEventListener('scroll', onScroll, { capture: true, passive: true }); window.addEventListener('resize', onScroll);
  return () => {
    cancelAnimationFrame(raf); reset();
    document.removeEventListener('touchstart', start); document.removeEventListener('touchmove', move);
    document.removeEventListener('touchend', end); document.removeEventListener('touchcancel', reset);
    document.removeEventListener('scroll', onScroll, { capture: true }); window.removeEventListener('resize', onScroll);
  };
}
