// Large panels over the 3D view: saved runs, accuracy on this Mac, and the offer to reopen an earlier result.
import { useEffect, useState } from 'react';
import { CHECKS } from '../analysis/reference';
import { PRESETS, type Preset } from '../geometry/tunnel';
import { validate } from './checks';
import { openRun, run } from './engine';
import { refresh, remove, thin } from './library';
import { type Saved, set, useApp } from './store';

export const bytes = (b: number): string => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);
export const when = (iso: string): string => new Date(iso).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' });
export function Sheet({ title, children, wide }: { title: string; children: React.ReactNode; wide?: boolean }) {
  return <section className={`big ${wide ? 'wide' : ''}`} role="dialog" aria-label={title}><header><h2>{title}</h2><button type="button" onClick={() => set({ sheet: '' })}>Close</button></header>{children}</section>;
}
function Thumb({ id }: { id: string }) {
  const [url, setUrl] = useState(''); useEffect(() => { let u = '', on = true; void window.aero.runs.read(id, 'thumb.png').then((d) => { if (d && on) { u = URL.createObjectURL(new Blob([d as Uint8Array<ArrayBuffer>], { type: 'image/png' })); setUrl(u); } }); return () => { on = false; if (u) URL.revokeObjectURL(u); }; }, [id]);
  return url ? <img src={url} alt="" /> : <div className="nothumb" />;
}
export const drag = (r: Saved): string => { const d = r.meta.numbers.drag; return d ? `${Math.abs(d[0]) >= 100 ? Math.round(d[0]).toLocaleString("en") : d[0].toPrecision(3)} N drag` : 'No result'; };
export function Runs() {
  const { runs, free, runId, phase } = useApp(), [sure, setSure] = useState(''), busy = ['running', 'paused', 'preparing', 'opening'].includes(phase); useEffect(() => { void refresh(); }, []);
  return <Sheet title="Saved runs">
    {free < 20e9 && <p className="note warn">Only {bytes(free)} of disk space is free. Delete runs you no longer need.</p>}
    {!runs.length && <p className="hint">Every finished run is kept here. None yet.</p>}
    <ul className="runs" data-testid="runs">{runs.map((r) => <li key={r.id} aria-current={r.id === runId}><Thumb id={r.id} /><div><b>{r.meta.name}</b><span>{r.meta.status === 'done' ? drag(r) : 'Stopped early'}, {r.meta.kmh} km/h, {r.meta.preset}</span><span>{when(r.meta.created)}, {bytes(r.bytes)}{r.meta.snapshots ? `, ${r.meta.snapshots} snapshots` : ''}</span></div>
      <button type="button" disabled={busy || r.meta.status !== 'done'} onClick={() => void openRun(r.id)}>Open</button>
      {r.meta.snapshots > 1 && <button type="button" title="Keep every second snapshot of the flow" onClick={() => void thin(r.id)}>Thin out</button>}
      {sure === r.id ? <button type="button" className="danger" onClick={() => { setSure(''); void remove(r.id); }}>Delete for good</button> : <button type="button" disabled={busy && r.id === runId} onClick={() => setSure(r.id)}>Delete</button>}</li>)}</ul>
    {runs.length > 0 && <p className="hint">{runs.length} runs use {bytes(runs.reduce((a, r) => a + r.bytes, 0))}. {bytes(free)} free.</p>}
  </Sheet>;
}
export function Validation() {
  const { checks, checking, phase, info, precise } = useApp(), [preset, setPreset] = useState<Preset>('Standard'), busy = !!checking || !!precise || ['running', 'paused', 'preparing', 'opening'].includes(phase), grids = [...new Set(checks.map((c) => c.N))].sort((a, b) => a - b);
  return <Sheet title="Accuracy on this Mac">
    <p>These three shapes have published drag. Running them here shows how far AeroLab is off on each grid.</p>
    <div className="buttons"><select aria-label="Grid to check" value={preset} onChange={(e) => setPreset(e.target.value as Preset)}>{Object.keys(PRESETS).map((p) => <option key={p}>{p}</option>)}</select><button type="button" className="primary" disabled={busy} data-testid="validate" onClick={() => { set({ sheet: '' }); void validate(preset).then(() => set({ sheet: 'validation' })); }}>Run the check</button></div>
    <table data-testid="checks"><thead><tr><th>Shape</th><th>Published Cd</th>{grids.map((g) => <th key={g}>{checks.find((c) => c.N === g)!.preset}, N {g}</th>)}</tr></thead><tbody>{CHECKS.map((c) => <tr key={c.id}><td><b>{c.name}</b><small>{c.source}</small></td><td>{c.published}</td>{grids.map((g) => { const r = checks.find((x) => x.id === c.id && x.N === g); if (!r) return <td key={g}>Not run</td>; const e = Math.round((r.cd / c.published - 1) * 100); return <td key={g}>{r.cd.toFixed(3)}<small>{e === 0 ? 'matches' : `${Math.abs(e)}% too ${e > 0 ? 'high' : 'low'}`}</small></td>; })}</tr>)}</tbody></table>
    {!grids.length && <p className="hint">Not run yet on this {info?.chip ?? 'Mac'}.</p>}
    <p className="hint">Drag of car-like shapes reads far too high in Live mode, and less so on finer grids. Comparing two designs on the same grid is much safer than trusting one number. Even agreement here says nothing about shapes unlike these.</p>
  </Sheet>;
}
export function Same() {
  const { same } = useApp(); if (!same) return null;
  return <div className="sheet" role="dialog" aria-label="Already run"><div><h2>You already have this result</h2><p>The same model and settings were run on {when(same.meta.created)}.</p><div className="buttons"><button type="button" onClick={() => { set({ same: null }); void run(true); }}>Run again</button><button type="button" className="primary" onClick={() => void openRun(same.id)}>Open it</button></div></div></div>;
}
