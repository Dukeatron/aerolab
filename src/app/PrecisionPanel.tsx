// Progress of a Precision run: which step, how drag settles, what the air looks like so far.
import { useEffect, useRef } from 'react';
import { Plot } from './Plot';
import { FINE, findFoam, gateFor, PUBLISHED, runGate, stopPrecise } from './precise';
import { type Fine, set, useApp } from './store';

/** Slow air blue, wind speed grey, fast air red: the same meaning as in the 3D view. */
function Slice({ d }: { d: Float32Array }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!, g = c.getContext('2d')!; let L = 0; for (let i = 0; i < d.length; i += 3) L = Math.max(L, d[i]!); const S = L / 9, x0 = -S, x1 = 3.2 * S, h = (x1 - x0) * (c.height / c.width); let z0 = Infinity; for (let i = 0; i < d.length; i += 3) z0 = Math.min(z0, d[i + 1]!);
    g.clearRect(0, 0, c.width, c.height); const best = new Float32Array(c.width * c.height).fill(NaN), k = c.width / (x1 - x0); for (let i = 0; i < d.length; i += 3) { const x = Math.floor((d[i]! - x0) * k), y = c.height - 1 - Math.floor((d[i + 1]! - z0) * k); if (x >= 0 && y >= 0 && x < c.width && y < c.height) best[y * c.width + x] = d[i + 2]!; }
    let v = best; for (let n = 0; n < 10; n++) { const o = Float32Array.from(v); for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) { const i = y * c.width + x; if (v[i] === v[i]) continue; let s = 0, m = 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) { const X = x + a, Y = y + b; if (X < 0 || Y < 0 || X >= c.width || Y >= c.height) continue; const q = v[Y * c.width + X]!; if (q === q) { s += q; m++; } } if (m) o[i] = s / m; } v = o; }
    const im = g.createImageData(c.width, c.height), mix = (a: number[], b: number[], t: number): number[] => a.map((q, i) => q + (b[i]! - q) * t); v.forEach((q, i) => { if (q !== q) return; const t = Math.min(1, Math.abs(q - 1) / (q < 1 ? 1 : 0.5)), [r, gg, b] = mix([222, 222, 218], q < 1 ? [28, 92, 171] : [200, 50, 47], t); im.data.set([r!, gg!, b!, 255], 4 * i); }); g.putImageData(im, 0, 0);
  }, [d]);
  return <figure className="slice"><canvas ref={ref} width={300} height={120} data-testid="precise-slice" aria-label="Air speed through the middle" /><figcaption>Air speed through the middle: blue is slower than the wind, red is faster.</figcaption></figure>;
}
export function Working() {
  const { precise: w, look } = useApp(); if (!w) return null; const from = Math.max(0, Math.min(100, Math.floor(w.t.length / 3)));
  return <aside className="panel results precise" aria-label="Precision run" data-testid="precise"><h2>Precision run</h2><p className="badge">Settling</p>
    <p><b>Step {w.step} of {w.of}.</b> {w.say}{w.cells ? `, ${(w.cells / 1e6).toFixed(2)} million cells` : ''}</p><progress value={w.iteration} max={w.iterations} aria-label="Iterations" /><p className="hint" data-testid="iteration">{w.iteration ? `Iteration ${w.iteration} of ${w.iterations}` : 'Building the grid'}</p>
    {w.t.length > 5 && <><h3>Drag and lift coefficients</h3><Plot lines={[{ name: 'Cd', x: [...w.t], y: [...w.cd] }, { name: 'Cl', x: [...w.t], y: [...w.cl] }]} xLabel="Iteration" unit="" dark={look.dark} from={w.t[from]!} />
      <h3>Equation error left</h3><Plot lines={['Velocity', 'Pressure'].map((name, k) => ({ name, x: w.residuals.map((r) => r[0]!), y: w.residuals.map((r) => r[k + 1]!) }))} xLabel="Iteration" unit="" log dark={look.dark} /></>}
    {w.slice && <Slice d={w.slice} />}{!w.exact && <p className="note">This model has holes in its surface, so a smooth closed skin around it is tested instead. Details smaller than about 1/190 of its length are rounded off.</p>}
    <div className="buttons"><button type="button" data-testid="precise-stop" onClick={stopPrecise}>Stop</button></div></aside>;
}
/** The part of Setup that belongs to Precision mode. */
export function Choice() {
  const s = useApp(), f = s.foam, g = gateFor(s.fine); if (!f) return <p className="hint">Looking for OpenFOAM…</p>;
  if (!f.version) return <div className="note" data-testid="no-foam">Precision mode uses OpenFOAM, a free program that is not on this Mac. To install it, paste this into Terminal, then look again. It needs Homebrew.<code>{f.install}</code><div className="buttons"><button type="button" onClick={() => void navigator.clipboard.writeText(f.install)}>Copy</button><button type="button" onClick={() => { set({ foam: null }); void findFoam(); }}>Look again</button></div></div>;
  return <><div className="row"><label htmlFor="fine">Grid</label><select id="fine" value={s.fine} onChange={(e) => set({ fine: Number(e.target.value) as Fine })}>{([64, 128, 256] as const).map((n) => <option key={n} value={n}>{FINE[n].name}</option>)}</select></div>
    <p className="hint">OpenFOAM {f.version}. Takes {FINE[s.fine].time} for the reference car on an M5 Pro, longer for detailed models. It gives the steady average, so there is nothing over time.</p>
    <p className="note" data-testid="gate">{g ? `The reference car reads Cd ${g.cd.toFixed(3)} on this Mac at this grid, against ${PUBLISHED} published (${g.cd > PUBLISHED ? '+' : ''}${((g.cd / PUBLISHED - 1) * 100).toFixed(1)}%). ${g.passed ? 'Passed.' : 'Not passed, so results are not marked as checked.'}` : 'Results are marked Checked only after the reference car passes on this Mac at this grid.'} <button type="button" className="link" disabled={!!s.precise} onClick={() => void runGate()}>{g ? 'Run it again' : 'Run the reference car'}</button></p>
    {s.wind > 0 && <p className="note warn">Precision mode uses even wind, not the wind profile set below.</p>}{!!s.placement?.spins?.length && <p className="note warn">Spinning parts stand still in Precision mode. Wheels do turn.</p>}{s.placement?.axles && !s.placement.wheels.length && <p className="note warn">Wheels set by the axle sliders stand still in Precision mode. Mark wheel parts instead.</p>}</>;
}
