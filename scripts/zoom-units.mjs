// Heights and widths measured from the screen (vh, dvh, vw) allow for this device's text size (src/device.ts sets --z
// beside the page's zoom): the browser enlarges them with everything else, so 100vh at 125% was a quarter taller than the
// window and the bottom of pages and pop-ups could not be reached (1.63.1). Stylesheets keep the plain units; the build
// (vite.config.js) turns 92vh into calc(92vh / var(--z, 1)). Media conditions and comments are left alone.
export function zoomUnits(css) {
  return css.replace(/\/\*[\s\S]*?\*\/|@(?:media|container|supports)[^{]*\{|(?<![\w.#-])(\d*\.?\d+)([dsl]?v[hw])\b/g, (all, n, unit) => (unit && Number(n) ? `calc(${n}${unit}/var(--z,1))` : all));
}
export const zoomUnitsPlugin = () => ({ name: 'rxpos-zoom-units', enforce: 'pre', transform: (code, id) => (/\.css(\?|$)/.test(id) && !/node_modules/.test(id) ? { code: zoomUnits(code), map: null } : null) });
