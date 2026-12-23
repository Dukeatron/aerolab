import { useEffect, useRef } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { DISCARD } from '../analysis/statistics';
import { history } from './engine';
import { useApp } from './store';

/** A canvas cannot read light-dark(), so let the browser work the colour out first. */
export function css(name: string): string { const e = document.createElement('i'); e.style.color = `var(${name})`; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; }
/** Live drag and lift coefficients. Both are dimensionless, so they share one axis. */
export function Graph({ dark }: { dark: boolean }) {
  const box = useRef<HTMLDivElement>(null), iterations = useApp((s) => !!s.outcome?.precision), run = useApp((s) => s.runId);
  useEffect(() => {
    const el = box.current!, ink = css('--ink-2'), grid = css('--rule'), font = '11px -apple-system, system-ui';
    const axis = { stroke: ink, font, grid: { stroke: grid, width: 1 }, ticks: { show: false } };
    const plot = new uPlot({
      width: el.clientWidth, height: el.clientHeight - 24, padding: [8, 20, 0, 0], cursor: { y: false, points: { size: 8 } }, legend: { live: true },
      scales: { x: { time: false, range: (_u, _a, b) => [0, history.it.length ? b : Math.max(12, b)] }, y: { range: (u) => {
        // The first moments of a run are a pressure shock, far off the scale of the result.
        const t = u.data[0], v: number[] = []; for (let i = 0; i < t.length; i++) if (t[i]! > Math.min(1, t[t.length - 1]! * 0.5)) v.push(u.data[1]![i]!, u.data[2]![i]!);
        if (!v.length) return [0, 1]; const s = v.sort((a, b) => a - b), a = s[Math.floor(s.length * 0.01)]!, b = s[Math.floor(s.length * 0.99)]!, m = Math.max(0.05, (b - a) * 0.15); return [Math.min(0, a - m), Math.max(0, b + m)];
      } } },
      axes: [{ ...axis, size: 26, values: (_u, v) => v.map((x) => `${x}`), grid: { show: false } }, { ...axis, size: 44 }],
      series: [{ label: iterations ? 'Iteration' : 'Body lengths of air', value: (_u, v) => (v == null ? '–' : v.toFixed(iterations ? 0 : 1)) }, { label: 'Drag, Cd', stroke: css('--series-1'), width: 2, value: (_u, v) => (v == null ? '–' : v.toFixed(3)) }, { label: 'Lift, Cl', stroke: css('--series-2'), width: 2, value: (_u, v) => (v == null ? '–' : v.toFixed(3)) }],
      hooks: { drawClear: [(u) => { const x = u.valToPos(history.it.length ? Math.max(0, history.it.length - 500) : DISCARD, 'x', true); u.ctx.save(); u.ctx.fillStyle = css('--wash'); u.ctx.fillRect(u.bbox.left, u.bbox.top, x - u.bbox.left, u.bbox.height); u.ctx.restore(); }], draw: [(u) => { u.ctx.save(); u.ctx.lineWidth = 4 * devicePixelRatio; u.ctx.strokeStyle = css('--wash'); u.ctx.lineJoin = 'round'; u.ctx.fillStyle = ink; u.ctx.font = `${11 * devicePixelRatio}px -apple-system, system-ui`; u.ctx.textAlign = 'left'; u.ctx.textBaseline = 'alphabetic'; for (const f of ['strokeText', 'fillText'] as const) u.ctx[f]('Settling, not counted', u.bbox.left + 8 * devicePixelRatio, u.bbox.top + 15 * devicePixelRatio); u.ctx.restore(); }] },
    }, [[], [], []], el);
    let seen = -1;
    const timer = setInterval(() => {
      const n = history.t.length; if (n === seen) return; seen = n; const step = Math.max(1, Math.ceil(n / 1500)), pick = (a: number[]) => { const o: number[] = []; for (let i = 0; i + step <= n; i += step) { let s = 0; for (let j = 0; j < step; j++) s += a[i + j]!; o.push(s / step); } return o; };
      plot.setData([pick(history.it.length ? history.it : history.t), pick(history.cd), pick(history.cl)]);
    }, 200);
    const size = new ResizeObserver(() => plot.setSize({ width: el.clientWidth, height: Math.max(40, el.clientHeight - 24) })); size.observe(el);
    return () => { clearInterval(timer); size.disconnect(); plot.destroy(); };
  }, [dark, iterations, run]);
  return <div className="graph" ref={box} data-testid="graph" />;
}
