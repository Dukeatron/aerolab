// Two to six runs side by side: linked views, differences, and maps of what changed (SPEC 7.7).
import { useEffect, useMemo, useRef, useState } from 'react';
import { CATALOGUE, entriesFor } from '../analysis/catalogue';
import { difference, obstacles } from '../analysis/compare';
import type { RunData } from '../analysis/run';
import { StoredFlow } from '../render/field';
import { type Look, View, type ViewName } from '../render/view';
import { getDevice } from './gpu';
import { read, readModel } from './library';
import { airTexture, fieldOf, forget } from './paint';
import { short } from './Plot';
import { drag, Sheet, when } from './Sheets';
import { shapeOf } from './shapes';
import { set, useApp } from './store';

interface Loaded { r: RunData; shape: Awaited<ReturnType<typeof shapeOf>> }
const VIEWS: [ViewName, string][] = [['surface', 'Surface'], ['slice', 'Slice'], ['wake', 'Wake'], ['air', 'Air']];
/** One view per run, all sharing the camera that was moved last. */
function Pane({ n, item, look, field, minus, first, views, speed }: { n: number; item: Loaded; look: Look; field: string; minus: RunData | null; first: RunData; views: React.RefObject<Set<View>>; speed: number }) {
  const ref = useRef<HTMLCanvasElement>(null), look0 = useRef(look), [note, setNote] = useState(''), view = useRef<View | null>(null); look0.current = look;
  useEffect(() => { let on = true, v: View | null = null, flow: StoredFlow | null = null; void getDevice().then((d) => { if (!on) return; const { r, shape } = item; v = new View(d, ref.current!); v.setShape(shape.positions, shape.index, shape.size, true); flow = new StoredFlow(d, r.half, r.solid, r.meta.dims); v.setFlow(flow, { cell: r.meta.cell, shift: r.meta.shift, dims: r.meta.dims, ground: r.meta.ground }); view.current = v; views.current.add(v); paint();
    const tick = (): void => { if (!on || !v) return; v.draw({ ...look0.current, custom: own.current }, false); requestAnimationFrame(tick); }; requestAnimationFrame(tick); }); return () => { on = false; if (v) { views.current.delete(v); v.dispose(); } flow?.dispose(); view.current = null; }; }, [item]); // eslint-disable-line
  const own = useRef<Look['custom']>(null);
  /** Paints a field with the range of the first run, or the difference from it. */
  const paint = (): void => { const v = view.current; setNote(''); own.current = null; if (!v || (look0.current.view !== 'slice' && look0.current.view !== 'surface')) return; const base = fieldOf(first, field, speed), f = item.r === first ? base : fieldOf(item.r, field, speed); if (!base || !f) return; let { texture, custom } = f; custom = { ...custom, lo: base.custom.lo, hi: base.custom.hi };
    if (minus && item.r !== first) { const g = minus === first ? base : fieldOf(minus, field, speed)!, same = minus.half.region.size.every((n, i) => n === item.r.half.region.size[i]); if (!same) { setNote('The tunnels differ in size, so the difference cannot be drawn.'); } else if (custom.where === 'air') { const w = f.value.map((q, i) => q - g.value[i]!); texture = airTexture(item.r, w); } else { const A = f.texture, B = g.texture, o = new Float16Array(A.length); for (let i = 0; i < A.length; i += 2) if (A[i + 1]! && B[i + 1]!) { o[i] = A[i]! - B[i]!; o[i + 1] = 1; } texture = o; } if (same) { const m = Math.max(Math.abs(custom.lo), Math.abs(custom.hi)) / 3; custom = { ...custom, signed: true, lo: -m, hi: m, name: `Change in ${custom.name.toLowerCase()}` }; } }
    v.setCustom(texture, item.r.half.region.size); own.current = custom; setNote((n) => n || `${custom.name}: ${short(custom.lo * custom.k)} to ${short(custom.hi * custom.k)} ${custom.unit}`); };
  useEffect(paint, [field, minus, look.view, speed, first]); // eslint-disable-line
  const link = (): void => { const v = view.current; if (v) for (const o of views.current) if (o !== v) o.camera.pose = v.camera.pose; };
  return <figure><canvas ref={ref} onPointerMove={(e) => { if (e.buttons) link(); }} onWheel={() => requestAnimationFrame(link)} aria-label={item.r.meta.name} /><figcaption><b>{n}. {item.r.meta.name}</b> {item.r.meta.kmh} km/h, {item.r.meta.preset}<small>{note}</small></figcaption></figure>;
}
export function Compare() {
  const { runs, look: base, compare, kmh } = useApp(), done = runs.filter((r) => r.meta.status === 'done'), [items, setItems] = useState<Loaded[]>([]), [bad, setBad] = useState(''), [listing, setListing] = useState(compare.length < 2), [view, setView] = useState<ViewName>('surface'), [air, setAir] = useState('air-speed'), [surf, setSurf] = useState('surface-cp'), [diff, setDiff] = useState(false), [axis, setAxis] = useState<0 | 1 | 2>(1), views = useRef(new Set<View>());
  useEffect(() => { let on = true; setBad(''); void Promise.all(compare.map(async (id) => items.find((i) => i.r.meta.id === id) ?? { r: await read(id), shape: await readModel(runs.find((q) => q.id === id)!.meta.modelHash).then((m) => shapeOf(m, runs.find((q) => q.id === id)!.meta)) })).then((l) => { if (on) setItems(l); }).catch((e: Error) => { if (on) setBad(e.message); }); return () => { on = false; }; }, [compare]); // eslint-disable-line
  useEffect(() => forget, []); // the last run compared would otherwise stay in memory
  const [a, ...rest] = compare.map((id) => runs.find((r) => r.id === id)!).filter(Boolean), field = view === 'slice' ? air : surf, look: Look = useMemo(() => ({ ...base, view, axis, at: 0.5, tilt: 0, average: true, rake: view === 'air' ? base.rake : null, particles: 30_000 }), [base, view, axis]), toggle = (id: string): void => set({ compare: compare.includes(id) ? compare.filter((q) => q !== id) : compare.length < 6 ? [...compare, id] : compare });
  const rows = a ? entriesFor(a.meta.type).filter((e) => a.meta.numbers[e.id]) : [], coarse = compare.length > 1 && (a?.meta.N ?? 999) < 96;
  return <Sheet title="Compare" wide><details open={listing} onToggle={(e) => setListing(e.currentTarget.open)}><summary>Runs to compare ({compare.length} of 6)</summary><ul className="pick" data-testid="pick">{done.map((r) => <li key={r.id}><label className="check"><input type="checkbox" checked={compare.includes(r.id)} onChange={() => toggle(r.id)} />{r.meta.name}, {drag(r)}, {r.meta.kmh} km/h, {r.meta.preset}, {when(r.meta.created)}</label></li>)}</ul>{!done.length && <p className="hint">Finish at least two runs first.</p>}</details>
    {bad && <p className="note warn">{bad}</p>}
    {items.length > 1 && <><div className="buttons"><div className="seg small" role="group" aria-label="View">{VIEWS.map(([v, n]) => <button type="button" key={v} aria-pressed={view === v} onClick={() => setView(v)}>{n}</button>)}</div>
      {(view === 'slice' || view === 'surface') && <><select aria-label="Colour by" value={field} onChange={(e) => (view === 'slice' ? setAir : setSurf)(e.target.value)}>{CATALOGUE.filter((e) => e.id.startsWith(view === 'slice' ? 'air-' : 'surface-')).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select><label className="check"><input type="checkbox" checked={diff} onChange={(e) => setDiff(e.target.checked)} />Show the change from the first run</label></>}
      {view === 'slice' && <select aria-label="Slice direction" value={axis} onChange={(e) => setAxis(Number(e.target.value) as 0)}><option value={1}>Side</option><option value={2}>Top</option><option value={0}>Across</option></select>}</div>
      <div className="panes" data-count={items.length}>{items.map((i, k) => <Pane n={k + 1} key={i.r.meta.id} item={i} look={look} field={field} minus={diff ? items[0]!.r : null} first={items[0]!.r} views={views} speed={kmh} />)}</div></>}
    {a && rest.length > 0 && <>{rest.map((b, k) => { const o = obstacles(a.meta, b.meta); return o.length ? <p className="note warn" key={b.id} data-testid="obstacles">No percentages for {k + 2}. {b.meta.name}, because it was not run like the first. {o.join('. ')}.</p> : null; })}
      {coarse && <p className="note warn">These runs use the Preview grid. Do not judge wings or other small parts from them.</p>}
      <div className="scroll tall"><table data-testid="differences"><thead><tr><th>Quantity</th><th>1. {a.meta.name}</th>{rest.map((b, k) => <th key={b.id} colSpan={2}>{k + 2}. {b.meta.name}</th>)}</tr></thead><tbody>{rows.map((e) => <tr key={e.id}><td>{e.name}{e.cls !== 'Resolved' && <span className="tag">{e.cls}</span>}</td><td>{short(a.meta.numbers[e.id]![0])} {e.unit}</td>{rest.flatMap((b) => { const d = difference(a.meta, b.meta, e.id), v = b.meta.numbers[e.id]; return [<td key={b.id}>{v ? `${short(v[0])} ${e.unit}` : '–'}</td>, <td key={`${b.id}d`}>{d?.text ?? '–'}</td>]; })}</tr>)}</tbody></table></div>
      <p className="hint">A percentage appears only when the runs match in every setting and the change is larger than the ± of both.</p></>}
  </Sheet>;
}
