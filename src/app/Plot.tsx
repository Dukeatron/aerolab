// The two chart forms of the Data Explorer: lines with a crosshair, and a heat map.
import { useEffect, useRef } from 'react';
import uPlot from 'uplot';
import type { Line } from '../analysis/catalogue';
import { rgb, stops } from '../render/theme';
import { css } from './Graph';

export const short = (v: number | null | undefined): string => { if (v == null || !Number.isFinite(v)) return '–'; const a = Math.abs(v); return a === 0 ? '0' : a >= 1e6 || a < 1e-3 ? v.toExponential(1) : a >= 100 ? Math.round(v).toLocaleString('en') : String(+v.toPrecision(3)); };
export function Plot({ lines, xLabel, unit, log, dark, points }: { lines: Line[]; xLabel: string; unit: string; log?: boolean; dark: boolean; points?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current!, ink = css('--ink-2'), rule = css('--rule'), font = '11px -apple-system, system-ui', use = lines.slice(0, 4), axis = { stroke: ink, font, grid: { stroke: rule, width: 1 }, ticks: { show: false } };
    const cols = use.map((l) => { const n = l.x.map((x, i) => [x, l.y[i]!, l.low?.[i], l.high?.[i]] as const).filter((q) => !log || (q[0] > 0 && q[1] > 0)).sort((a, b) => a[0] - b[0]), xs: number[] = [], ys: number[] = [], lo: number[] = [], hi: number[] = []; for (const q of n) { if (xs.length && q[0] === xs[xs.length - 1]) continue; xs.push(q[0]); ys.push(q[1]); lo.push(q[2] ?? NaN); hi.push(q[3] ?? NaN); } return [xs, ys, ...(use[0]!.low ? [lo, hi] : [])] as uPlot.AlignedData; });
    const series: uPlot.Series[] = [{ label: xLabel, value: (_u, v) => short(v) }], bands: uPlot.Band[] = [];
    use.forEach((l, i) => { const stroke = css(`--series-${i + 1}`); series.push({ label: l.name, stroke, width: 2, spanGaps: true, points: { show: !!points, size: 8, fill: stroke }, value: (_u, v) => short(v) }); if (use[0]!.low) { const k = series.length; series.push({ label: `${l.name}, 95% low`, stroke, width: 1, dash: [4, 4], spanGaps: true, points: { show: false }, value: (_u, v) => short(v) }, { label: `${l.name}, 95% high`, stroke, width: 1, dash: [4, 4], spanGaps: true, points: { show: false }, value: (_u, v) => short(v) }); bands.push({ series: [k + 1, k], fill: stroke.replace('rgb(', 'rgba(').replace(')', ', .12)') }); } });
    const p = new uPlot({ width: el.clientWidth, height: 300, padding: [12, 16, 0, 0], cursor: { y: false, points: { size: 8 } }, scales: { x: { time: false, distr: log ? 3 : 1 }, y: { distr: log ? 3 : 1 } }, bands, series, axes: [{ ...axis, size: 40, label: xLabel, labelSize: 16, labelFont: font, grid: { show: false }, values: (_u, v) => v.map((q) => (q == null ? '' : short(q))) }, { ...axis, size: 60, label: unit || undefined, labelSize: 16, labelFont: font, values: (_u, v) => v.map((q) => (q == null ? '' : short(q))) }] }, use.length === 1 ? cols[0]! : uPlot.join(cols), el);
    const size = new ResizeObserver(() => p.setSize({ width: el.clientWidth, height: 300 })); size.observe(el); return () => { size.disconnect(); p.destroy(); };
  }, [lines, xLabel, unit, log, dark, points]);
  return <div className="plot" ref={box} data-testid="plot" />;
}
export function Heat({ x, y, z, xLabel, yLabel, unit, dark }: { x: number[]; y: number[]; z: number[][]; xLabel: string; yLabel: string; unit?: string; dark: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null), flat = z.flat().filter(Number.isFinite), lo = Math.min(...flat), hi = Math.max(...flat);
  useEffect(() => { const c = ref.current!, g = c.getContext('2d')!, ramp = stops('speed', dark).map(rgb), im = g.createImageData(x.length, y.length); c.width = x.length; c.height = y.length; z.forEach((col, i) => col.forEach((v, j) => { const t = Math.max(0, Math.min(3.999, ((v - lo) / (hi - lo || 1)) * 4)), k = Math.floor(t), o = 4 * ((y.length - 1 - j) * x.length + i); if (!Number.isFinite(v)) return; for (let a = 0; a < 3; a++) im.data[o + a] = 255 * (ramp[k]![a]! + (ramp[k + 1]![a]! - ramp[k]![a]!) * (t - k)); im.data[o + 3] = 255; })); g.putImageData(im, 0, 0); }, [x, y, z, dark, lo, hi]);
  const tip = (e: React.MouseEvent<HTMLCanvasElement>): void => { const b = e.currentTarget.getBoundingClientRect(), i = Math.min(x.length - 1, Math.floor(((e.clientX - b.left) / b.width) * x.length)), j = Math.min(y.length - 1, Math.floor((1 - (e.clientY - b.top) / b.height) * y.length)); e.currentTarget.title = `${xLabel} ${short(x[i])}, ${yLabel} ${short(y[j])}: ${short(z[i]?.[j])}`; };
  return <div className="heat"><span className="ylab">{yLabel}, {short(y[0])} to {short(y[y.length - 1])}</span><canvas ref={ref} onMouseMove={tip} role="img" aria-label={`${yLabel} against ${xLabel}`} /><span>{xLabel}, {short(x[0])} to {short(x[x.length - 1])}</span><span className="key"><i>{short(lo)}</i><b style={{ background: `linear-gradient(90deg, ${stops('speed', dark).join(',')})` }} /><i>{short(hi)}{unit ? ` ${unit}` : ''}</i></span></div>;
}
