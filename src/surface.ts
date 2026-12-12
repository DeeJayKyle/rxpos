// Surface styles: a look-and-feel layer the user switches, independent of the colour theme (themes.js). Each style
// only changes how surfaces are rendered (backgrounds, borders, shadows, blur) via CSS under [data-surface="…"] in
// styles.css; the colour tokens and text colours stay the theme's, so contrast is preserved across every palette and
// in light and dark. (See the four styles below.)
export const STYLES = [
  // 1.37.0 (the owner's choice): the look of the rebuild's screens. 1.42 (review item 7): the only style; the other 12
  // (Flat, Glass, Clay, Skeuomorphism, Neumorphism, the Linux and Apple styles) are retired, as they were faint or slow
  // on cheap phones. A saved choice of one of them opens as Clinic.
  { id: 'clinic', name: 'Clinic', hint: 'Dark flat menu, white top bar, plain white cards, big teal page titles', group: '' },
];
export const styleById = (id: string | null) => STYLES.find((s) => s.id === id) || STYLES[0];

/** Apply a surface style to the page (a data attribute on <html>; CSS does the rest). */
export function applyStyle(id: any) {
  document.documentElement.dataset.surface = styleById(id).id;
}

const KEY = 'rxpos-surface-style';
export const savedStyle = () => { try { return styleById(localStorage.getItem(KEY)).id; } catch { return 'clinic'; } };
export const saveStyle = (id: any) => { try { localStorage.setItem(KEY, styleById(id).id); } catch { /* storage blocked */ } };
