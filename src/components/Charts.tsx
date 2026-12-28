// Bar and area charts (split out, 2026-12; code unchanged)
import { dateLocale } from '../showdate.ts';
import { useState } from 'react';


/** Short money for chart axes: 1.2M, 350K, 900 */
export const compact = (n: any) => {
  const a = Math.abs(n);
  return a >= 1e9 ? (n / 1e9).toFixed(a >= 1e10 ? 0 : 1) + 'B' : a >= 1e6 ? (n / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M' : a >= 1e3 ? Math.round(n / 1e3) + 'K' : String(Math.round(n));
};

/** A rounded axis top so grid lines fall on tidy numbers */
const niceMax = (v: any): number => { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= v)!; };


/** Chart frame: y-axis values on recessive grid lines, the plot, first / last x labels, an empty state */
function ChartFrame({ max, height, empty, first, last, children }: any) {
  return (
    <div className="chart">
      <div className="chart-plot" style={{ height }}>
        <div className="chart-grid" aria-hidden="true">{[1, 0.5, 0].map((f) => <div key={f} style={{ bottom: `${f * 100}%` }}><span>{compact(max * f)}</span></div>)}</div>
        {children}
        {empty && <div className="chart-empty">{empty}</div>}
      </div>
      <div className="chart-x"><span>{axisLabel(first)}</span><span>{axisLabel(last)}</span></div>
    </div>
  );
}


/** a chart's day label (2026-12-01) as the dashboard writes it (Tue 1 Dec), other labels as they are (1.46 matching charts) */
const axisLabel = (l: any) => {
  if (typeof l !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(l)) return l;
  const d = new Date(l + 'T12:00');
  return Number.isNaN(d.getTime()) ? l : d.toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' });
};

/** Vertical bar chart: data = [{label, values: [n, …]}], series = [{name}] (colours follow the series order) */
export function BarChart({ data, series, fmt, height = 180, empty = 'Nothing recorded in this period yet' }: any) {
  const max = niceMax(Math.max(0, ...data.flatMap((d: any) => d.values)));
  const [hover, setHover] = useState<any>(null);
  const none = !data.some((d: any) => d.values.some((v: any) => v > 0));
  // the best day stands out, as on the dashboard's trend (1.46 matching charts)
  const best = data.length > 2 ? data.reduce((b: number, d: any, i: number) => ((d.values[0] || 0) > (data[b]?.values[0] || 0) ? i : b), 0) : -1;
  return (
    <div onMouseLeave={() => setHover(null)}>
      <ChartFrame max={max} height={height} empty={none && empty} first={data[0]?.label} last={data[data.length - 1]?.label}>
        <div className="bars">
          {data.map((d: any, n: any) => (
            <div key={d.label} className={'bar-group' + (hover === n ? ' on' : '') + (n === best && (d.values[0] || 0) > 0 ? ' best' : '')} onMouseEnter={() => setHover(n)} onFocus={() => setHover(n)} tabIndex={0} role="img"
              aria-label={`${axisLabel(d.label)}: ${d.values.map((v: any, i: any) => `${series[i].name} ${fmt(v)}`).join(', ')}`}>
              {d.values.map((v: any, i: any) => <div key={i} className={'bar-fill s' + (i + 1)} style={{ height: v > 0 ? `max(2px, ${(v / max) * 100}%)` : 0 }} />)}
              {hover === n && (
                <div className={'chart-tooltip' + (n > data.length * 0.6 ? ' left' : '')} role="status">
                  <strong>{axisLabel(d.label)}</strong>
                  {d.values.map((v: any, i: any) => <span key={i}><i className={'viz-swatch s' + (i + 1)} />{series[i].name}<b>{fmt(v)}</b></span>)}
                </div>
              )}
            </div>
          ))}
        </div>
      </ChartFrame>
      {series.length > 1 && <div className="legend chart-legend">{series.map((x: any, i: any) => <span key={x.name}><i className={'viz-swatch s' + (i + 1)} />{x.name}</span>)}</div>}
    </div>
  );
}


/** Smooth area chart for a single series: data = [{label, value}] */
export function AreaChart({ data, fmt, height = 170, empty = 'No sales in this period yet' }: any) {
  const [hover, setHover] = useState<any>(null);
  const W = 600, H = height;
  const max = niceMax(Math.max(0, ...data.map((d: any) => d.value)));
  const pts = data.map((d: any, i: any) => [(i * W) / Math.max(1, data.length - 1), H - (d.value / max) * H]);
  const path = pts.map((p: any, i: any) => {
    if (!i) return `M${p[0]},${p[1]}`;
    const [x0, y0] = pts[i - 1];
    const cx = (x0 + p[0]) / 2;
    return `C${cx},${y0} ${cx},${p[1]} ${p[0]},${p[1]}`;
  }).join(' ');
  const total = data.reduce((a: any, d: any) => a + d.value, 0);
  const onMove = (e: any) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left) / r.width) * (data.length - 1));
    setHover(Math.max(0, Math.min(data.length - 1, i)));
  };
  const h = hover != null ? pts[hover] : null;
  return (
    <div>
      <div className="chart-total">Total <strong>{fmt(total)}</strong></div>
      <ChartFrame max={max} height={H} empty={!total && empty} first={data[0]?.label} last={data[data.length - 1]?.label}>
        <svg className="area-chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ height: H }} onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img" aria-label={`Sales, total ${fmt(total)}`}>
          <defs>
            <linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--viz-1)" stopOpacity=".22" />
              <stop offset="100%" stopColor="var(--viz-1)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {total > 0 && pts.length > 1 && <path d={`${path} L${W},${H} L0,${H} Z`} fill="url(#areaFill)" />}
          {total > 0 && pts.length > 1 && <path className="line" d={path} vectorEffect="non-scaling-stroke" />}
          {h && total > 0 && <line className="crosshair" x1={h[0]} x2={h[0]} y1="0" y2={H} vectorEffect="non-scaling-stroke" />}
        </svg>
        {h && total > 0 && <>
          <i className="area-dot" style={{ left: `${(h[0] / W) * 100}%`, top: `${(h[1] / H) * 100}%` }} />
          <div className={'chart-tooltip' + (hover > data.length * 0.6 ? ' left' : '')} style={{ left: `${(h[0] / W) * 100}%`, top: `${(h[1] / H) * 100}%` }} role="status">
            <strong>{data[hover].label}</strong><span><i className="viz-swatch s1" />Sales<b>{fmt(data[hover].value)}</b></span>
          </div>
        </>}
      </ChartFrame>
    </div>
  );
}
