import { useMemo, useState } from 'react';
import { type Estimate, kgf, newtons } from '../analysis/statistics';
import { referenceError } from '../analysis/reference';
import { CATALOGUE, Context } from '../analysis/catalogue';
import { secondOpinion } from '../analysis/forces';
import { airFrom } from '../solver/plan';
import { gridCheck, nextDown } from './checks';
import { current } from './engine';
import { set, useApp } from './store';

const pm = (e: Estimate, digits = 3): string => `${e.mean.toFixed(digits)}${Number.isFinite(e.error) ? ` ± ${e.error.toFixed(digits)}` : ''}`;
const big = (n: number): string => (Math.abs(n) >= 100 ? Math.round(n).toLocaleString('en') : Math.abs(n) >= 10 ? n.toFixed(1) : Math.abs(n) >= 0.1 ? n.toFixed(2) : n.toPrecision(2));

export function Results() {
  const s = useApp(), o = s.outcome, [why, setWhy] = useState(false);
  if (!o) return <aside className="panel results" aria-label="Results"><h2>Results</h2><p className="hint">Press Run to see drag and lift here.</p></aside>;
  const r = { speed: s.kmh / 3.6, area: o.area, density: airFrom(s.air).density }, drag = newtons(o.cd.mean, r), lift = newtons(o.cl.mean, r), settled = o.cd.converged, ref = referenceError(o.N, s.checks), power = drag * r.speed;
  const state = s.stale ? 'From previous settings' : settled ? 'Trend only' : s.phase === 'finished' ? 'Not settled' : 'Settling';
  return <aside className={`panel results ${settled && !s.stale ? '' : 'grey'}`} aria-label="Results" data-testid="results">
    <h2>Results</h2>
    <button type="button" className={`badge ${s.stale ? 'old' : settled ? 'trend' : ''}`} data-testid="badge" aria-expanded={why} onClick={() => setWhy(!why)}>{state}</button>
    {why && <p className="why">{s.stale ? 'A setting changed after this run. Run again to update it.' : settled ? 'The average is steady. Use it to compare designs run with the same settings, not as an exact value.' : 'The average is still moving, so do not rely on these numbers yet.'} {o.type === 'vehicle'
      ? `On ${ref.N === o.N ? 'this' : 'the closest'} grid checked${ref.here ? ' on this Mac' : ''}, the reference car reads ${ref.percent}% too high.` : 'No reference shape resembles this object, so its error is unknown.'} The ± covers unsteady air only, not grid error.</p>}
    <dl>
      <div className="lead"><dt>Drag</dt><dd><b data-testid="drag">{big(drag)}</b> N<small>{big(kgf(drag))} kg of push</small></dd></div>
      <div><dt>Drag coefficient, Cd</dt><dd data-testid="cd">{pm(o.cd)}</dd></div>
      <div><dt>Cd × area</dt><dd>{(o.cd.mean * o.area).toPrecision(3)} m²</dd></div>
      <div><dt>Power to push through the air</dt><dd>{power >= 1000 ? `${(power / 1000).toFixed(1)} kW` : `${big(power)} W`}</dd></div>
      <div className="lead"><dt>{lift < 0 ? 'Downforce' : 'Lift'} <span className="tag" title="On the reference car, lift still changes with the grid.">Rough</span></dt><dd><b>{big(Math.abs(lift))}</b> N<small>{big(kgf(Math.abs(lift)))} kg</small></dd></div>
      <div><dt>Lift coefficient, Cl</dt><dd>{pm(o.cl)}</dd></div>
      <div><dt>Side force coefficient, Cs</dt><dd>{pm(o.cs)}</dd></div>
      <div><dt>Frontal area</dt><dd>{o.area.toPrecision(3)} m²</dd></div>
      <div><dt>Blockage</dt><dd>{(o.blockage * 100).toFixed(1)}%</dd></div>
    </dl>
    <Extra />
    <div className="buttons"><button type="button" className="primary" onClick={() => set({ sheet: 'data' })}>More data</button>{nextDown(o.N) && <button type="button" disabled={!!s.checking || s.phase !== 'finished' || s.stale} title="Repeats the run on the next coarser grid" onClick={() => void gridCheck()}>Grid check</button>}</div>
    {s.verdict && <p className="note" data-testid="verdict">{s.verdict}</p>}
    <p className="note">Lift and downforce are rough. Compare them only between runs at Standard or finer: on the Preview grid, small wings and other thin parts cannot be judged.</p>
    <p className="hint">Live mode, grid N {o.N}, run at {o.kmh} km/h, {o.wallModel ? 'turbulent' : 'smooth'} surface air, average of {o.cd.blocks} body lengths of flow.</p>
  </aside>;
}

/** Figures that only make sense for one kind of object. They need the full data, so they appear once it has been read. */
function Extra() {
  const s = useApp(), d = current(), x = useMemo(() => (d ? new Context(d, s.kmh) : null), [d, s.kmh]); if (!x || s.stale) return null;
  const pick: Record<string, string[]> = { vehicle: ['front-down', 'rear-down', 'balance', 'top-speed'], flying: ['l-d', 'cm', 'glide'], standing: ['base-shear', 'overturning', 'shedding'], free: ['terminal', 'tumble'] };
  const rows = pick[x.r.meta.type]!.flatMap((id) => { const e = CATALOGUE.find((q) => q.id === id)!, v = e.value(x); return v.kind === 'number' ? [{ e, v: v.value }] : []; }), gap = secondOpinion(x.r);
  return <dl data-testid="extra">{rows.map(({ e, v }) => <div key={e.id}><dt title={e.plain}>{v < 0 && e.id.endsWith('-down') ? e.name.replace('downforce', 'lift') : e.name}{e.cls !== 'Resolved' && <span className="tag">Rough</span>}</dt><dd>{big(e.id.endsWith('-down') ? Math.abs(v) : v)} {e.unit}</dd></div>)}
    <div><dt title="Drag worked out a second way, from the air behind the object">Second opinion on drag</dt><dd>{gap.difference < 0.15 ? 'Agrees within' : 'Differs by'} {Math.max(1, Math.ceil(gap.difference * 100))}%</dd></div></dl>;
}
