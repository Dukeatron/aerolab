import { useState } from 'react';
import { type Estimate, kgf, newtons } from '../analysis/statistics';
import { referenceError } from '../analysis/reference';
import { AIR } from '../solver/plan';
import { useApp } from './store';

const pm = (e: Estimate, digits = 3): string => `${e.mean.toFixed(digits)}${Number.isFinite(e.error) ? ` ± ${e.error.toFixed(digits)}` : ''}`;
const big = (n: number): string => (Math.abs(n) >= 100 ? Math.round(n).toLocaleString('en') : Math.abs(n) >= 10 ? n.toFixed(1) : Math.abs(n) >= 0.1 ? n.toFixed(2) : n.toPrecision(2));

export function Results() {
  const s = useApp(), o = s.outcome, [why, setWhy] = useState(false);
  if (!o) return <aside className="panel results" aria-label="Results"><h2>Results</h2><p className="hint">Press Run to see drag and lift here.</p></aside>;
  const r = { speed: s.kmh / 3.6, area: o.area, density: AIR.density }, drag = newtons(o.cd.mean, r), lift = newtons(o.cl.mean, r), settled = o.cd.converged, ref = referenceError(o.N), power = drag * r.speed;
  const state = s.stale ? 'From previous settings' : settled ? 'Trend only' : s.phase === 'finished' ? 'Not settled' : 'Settling';
  return <aside className={`panel results ${settled && !s.stale ? '' : 'grey'}`} aria-label="Results" data-testid="results">
    <h2>Results</h2>
    <button type="button" className={`badge ${s.stale ? 'old' : settled ? 'trend' : ''}`} data-testid="badge" aria-expanded={why} onClick={() => setWhy(!why)}>{state}</button>
    {why && <p className="why">{s.stale ? 'A setting changed after this run. Run again to update it.' : settled ? 'The average is steady, but steady is not the same as correct. Differences between designs are not proven yet, least of all for wings and other thin parts.' : 'The average is still moving, so do not rely on these numbers yet.'} {o.type === 'vehicle'
      ? `On the closest grid checked, the reference car reads ${ref.percent}% too high.` : 'No reference shape resembles this object, so its error is unknown.'} The ± covers unsteady air only, not grid error.</p>}
    <dl>
      <div className="lead"><dt>Drag</dt><dd><b data-testid="drag">{big(drag)}</b> N<small>{big(kgf(drag))} kg of push</small></dd></div>
      <div><dt>Drag coefficient, Cd</dt><dd data-testid="cd">{pm(o.cd)}</dd></div>
      <div><dt>Cd × area</dt><dd>{(o.cd.mean * o.area).toPrecision(3)} m²</dd></div>
      <div><dt>Power to push through the air</dt><dd>{power >= 1000 ? `${(power / 1000).toFixed(1)} kW` : `${big(power)} W`}</dd></div>
      <div className="lead"><dt>{lift < 0 ? 'Downforce' : 'Lift'} <span className="tag" title="On the reference car, lift changes sign from one grid to another.">Rough</span></dt><dd><b>{big(Math.abs(lift))}</b> N<small>{big(kgf(Math.abs(lift)))} kg</small></dd></div>
      <div><dt>Lift coefficient, Cl</dt><dd>{pm(o.cl)}</dd></div>
      <div><dt>Side force coefficient, Cs</dt><dd>{pm(o.cs)}</dd></div>
      <div><dt>Frontal area</dt><dd>{o.area.toPrecision(3)} m²</dd></div>
      <div><dt>Blockage</dt><dd>{(o.blockage * 100).toFixed(1)}%</dd></div>
    </dl>
    <p className="note">Lift and downforce are rough: on the reference car they even change direction from one grid to another. In our check, a wing fitted backwards also seemed to add downforce, so do not judge wings with these numbers.</p>
    <p className="hint">Live mode, grid N {o.N}, run at {o.kmh} km/h, {o.wallModel ? 'turbulent' : 'smooth'} surface air, average of {o.cd.blocks} body lengths of flow.</p>
  </aside>;
}
