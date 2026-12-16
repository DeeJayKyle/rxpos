// Surface styles: a look-and-feel layer the user switches, independent of the colour theme (themes.js). Each style
// only changes how surfaces are rendered (backgrounds, borders, shadows, blur) via CSS under [data-surface="…"] in
// styles.css; the colour tokens and text colours stay the theme's, so contrast is preserved across every palette and
// in light and dark. (See the four styles below.)
export const STYLES = [
  // 1.37.0 (the owner's choice): the look of the rebuild's screens. 1.42 (review item 7): the only style; the other 12
  // (Flat, Glass, Clay, Skeuomorphism, Neumorphism, the Linux and Apple styles) are retired, as they were faint or slow
  // on cheap phones. A saved choice of one of them opens as Clinic.
  // 15 Dec 2026 (the owner's choice): RxPos Pro, the look and feel of RxPos Pro on top of Clinic (styles/pro.css).
  // The style a new device starts on; Clinic stays one click away (This device → Look).
  { id: 'pro', name: 'RxPos Pro', hint: 'Quiet menu with a teal pill, frosted pop-ups, soft lift, smooth motion', group: '' },
  { id: 'clinic', name: 'Clinic', hint: 'Dark flat menu, white top bar, plain white cards, big teal page titles', group: '' },
];
export const styleById = (id: string | null) => STYLES.find((s) => s.id === id) || STYLES[0];

/** Apply a surface style to the page (a data attribute on <html>; CSS does the rest). */
export function applyStyle(id: any) {
  const s = styleById(id).id, root = document.documentElement;
  // RxPos Pro builds on Clinic: Clinic's rules apply, then styles/pro.css
  root.dataset.surface = 'clinic';
  if (s === 'pro') root.dataset.ui = 'pro'; else delete root.dataset.ui;
}

const KEY = 'rxpos-surface-style';
// 15 Dec 2026: once, a device on Clinic moves to RxPos Pro (the owner's choice); after that its own choice stays
const PRO_ONCE = 'rxpos-pro-once';
export const savedStyle = () => {
  try {
    if (!localStorage.getItem(PRO_ONCE)) { localStorage.setItem(PRO_ONCE, '1'); localStorage.setItem(KEY, 'pro'); }
    return styleById(localStorage.getItem(KEY)).id;
  } catch { return STYLES[0].id; }
};
export const saveStyle = (id: any) => { try { localStorage.setItem(KEY, styleById(id).id); } catch { /* storage blocked */ } };
/** Whether this device uses the RxPos Pro style */
export const proUi = () => typeof document !== 'undefined' && document.documentElement.dataset.ui === 'pro';
