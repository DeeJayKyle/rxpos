// Surface styles: a look-and-feel layer the user switches, independent of the colour theme (themes.js). Each style
// only changes how surfaces are rendered (backgrounds, borders, shadows, blur) via CSS under [data-surface="…"] in
// styles.css; the colour tokens and text colours stay the theme's, so contrast is preserved across every palette and
// in light and dark. (See the four styles below.)
export const STYLES = [
  // 1.37.0 (the owner's choice): the look of the rebuild's screens, the default on every device that has not picked a style
  { id: 'clinic', name: 'Clinic', hint: 'Dark flat menu, white top bar, plain white cards, big teal page titles' },
  { id: 'flat', name: 'Flat', hint: 'The standard clean look' },
  { id: 'glass', name: 'Glassmorphism', hint: 'Frosted, translucent panels' },
  { id: 'clay', name: 'Claymorphism', hint: 'Soft, puffy, rounded' },
  { id: 'skeuomorphism', name: 'Skeuomorphism', hint: 'Tactile, with depth and bevels' },
  { id: 'neumorphism', name: 'Neumorphism', hint: 'Soft extruded, low contrast' },
  // 1.17.0 (the owner's choice): the feel of Linux desktops and of Apple's iPhone, in the theme's own colours
  { id: 'gnome', name: 'GNOME', hint: 'Linux Adwaita: clean rounded cards, centred title, pill buttons', group: 'Linux' },
  { id: 'kde', name: 'KDE Plasma', hint: 'Linux Breeze: crisp, compact, thin borders, blue focus', group: 'Linux' },
  { id: 'elementary', name: 'elementary OS', hint: 'Linux Pantheon: airy, warm greys, gentle shadows', group: 'Linux' },
  { id: 'ubuntu', name: 'Ubuntu', hint: 'Linux Yaru: a dock of big icons, rounded window cards', group: 'Linux' },
  { id: 'ios', name: 'iOS', hint: 'iPhone: big titles, frosted bars, grouped lists, springy', group: 'Apple' },
  { id: 'liquid', name: 'Liquid Glass', hint: 'iOS 26: clear glass tinted by what is behind, capsule bars', group: 'Apple' },
];
export const styleById = (id: string | null) => STYLES.find((s) => s.id === id) || STYLES[0];

/** Apply a surface style to the page (a data attribute on <html>; CSS does the rest). */
export function applyStyle(id: any) {
  document.documentElement.dataset.surface = styleById(id).id;
}

const KEY = 'rxpos-surface-style';
export const savedStyle = () => { try { return styleById(localStorage.getItem(KEY)).id; } catch { return 'clinic'; } };
export const saveStyle = (id: any) => { try { localStorage.setItem(KEY, styleById(id).id); } catch { /* storage blocked */ } };
