import { useEffect, useState } from 'react';
import { SHOW } from '../geometry/display';
import { PRESETS, type Preset } from '../geometry/tunnel';
import type { ObjectType } from '../import/understand';
import { SPEED } from '../import/understand';
import { sensitiveToSurface } from '../solver/settings';
import type { Ground, SurfaceAirflow } from '../solver/types';
import { configure, fits, gridOf, place, reynolds, run, secondsFor, setSpeed, setTime, splitParts, stop, tunnelFor } from './engine';
import type { Level } from '../analysis/run';
import { runBoth } from './checks';
import { bytes } from './Sheets';
import { runBytes } from './storage';
import { Choice } from './PrecisionPanel';
import { findFoam } from './precise';
import { set, useApp } from './store';

const clock = (s: number): string => (s < 90 ? `${Math.max(1, Math.round(s))} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`);
export const metres = (m: number): string => (m < 0.01 ? `${(m * 1000).toFixed(1)} mm` : m < 1 ? `${(m * 100).toFixed(1)} cm` : `${m.toFixed(2)} m`);
const TYPES: [ObjectType, string][] = [['vehicle', 'Road vehicle'], ['flying', 'Flying object'], ['standing', 'Standing object'], ['free', 'Free object']];

/** A number box that applies when the user finishes, so half-typed values never reach the solver. */
function Num({ id, value, onChange, min, max, step = 1, unit, digits = 0 }: { id: string; value: number; onChange: (v: number) => void; min: number; max: number; step?: number; unit: string; digits?: number }) {
  const [text, setText] = useState(value.toFixed(digits)); useEffect(() => setText(value.toFixed(digits)), [value, digits]);
  const apply = (): void => { const v = Number(text); if (text.trim() && Number.isFinite(v)) onChange(Math.min(max, Math.max(min, v))); else setText(value.toFixed(digits)); };
  return <span className="num"><input id={id} type="number" value={text} min={min} max={max} step={step} onChange={(e) => setText(e.target.value)} onBlur={apply} onKeyDown={(e) => { if (e.key === 'Enter') apply(); }} /><span>{unit}</span></span>;
}
const Row = ({ label, id, children }: { label: string; id: string; children: React.ReactNode }) => <div className="row"><label htmlFor={id}>{label}</label>{children}</div>;

export function Setup() {
  const s = useApp(), p = s.placement; if (!p || !s.understanding) return null;
  const busy = !!s.precise || ['running', 'paused', 'preparing', 'opening'].includes(s.phase), flying = p.type === 'flying', L = Math.max(...s.size), mach = s.kmh / 3.6 / 340.3;
  const presets = [...(Object.keys(PRESETS) as Preset[]), 'Maximum' as const], N = gridOf(s.preset), ok = fits(N), t = tunnelFor(N);
  const type = (v: ObjectType): void => { place({ type: v, ground: v === 'vehicle' ? 'moving' : v === 'standing' ? 'fixed' : 'none', spinWheels: v === 'vehicle' }); setSpeed(SPEED[v]); };
  const toggle = (key: 'hidden' | 'noSeal', i: number): void => { const n = new Set(p[key] ?? []); if (!n.delete(i)) n.add(i); if (key === 'hidden' && n.size === s.parts.length) return; place({ [key]: n }); };
  return <aside className="panel setup" aria-label="Setup">
    <h2>Setup</h2>
    <fieldset disabled={busy}>
      <Row label="Speed" id="speed"><Num id="speed" value={s.kmh} min={1} max={2000} unit="km/h" onChange={setSpeed} /></Row>
      <Row label="Method" id="mode"><select id="mode" value={s.mode} onChange={(e) => { set({ mode: e.target.value as 'live' }); if (e.target.value === 'precision' && !s.foam) void findFoam(); }}><option value="live">Live</option><option value="precision">Precision</option></select></Row>
      {s.mode === 'precision' ? <Choice /> : <>
      <Row label="Grid" id="grid"><select id="grid" value={s.preset} onChange={(e) => configure({ preset: e.target.value as Preset })}>{presets.map((q) => <option key={q} value={q} disabled={q !== 'Maximum' && !fits(PRESETS[q as keyof typeof PRESETS])}>{q}</option>)}</select></Row>
      <p className="hint" data-testid="estimate">{(t.cells / 1e6).toFixed(1)} million cells, {(t.bytes / 2 ** 30).toFixed(1)} GB{s.mlups ? `, about ${clock(secondsFor(N))}` : ', measuring this Mac…'}{ok ? '' : '. Too large, so the biggest grid that fits is used.'}</p>
      <Row label="Record" id="record"><select id="record" value={s.level} onChange={(e) => configure({ level: e.target.value as Level })}><option>Everything</option><option>Standard</option><option>Light</option></select></Row>
      <p className="hint">Saves about {bytes(runBytes(s.level, t.cells, s.free))}.</p></>}
      <Row label={flying ? 'Angle of attack' : 'Wind angle'} id="angle"><Num id="angle" value={flying ? p.pitch ?? 0 : p.yaw ?? 0} min={-180} max={180} unit="°" digits={1} step={0.5} onChange={(v) => place(flying ? { pitch: v } : { yaw: v })} /></Row>
      <Row label="Object" id="type"><select id="type" value={p.type} onChange={(e) => type(e.target.value as ObjectType)}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Row>
      <Row label="Ground" id="ground"><select id="ground" value={p.ground} onChange={(e) => place({ ground: e.target.value as Ground })}><option value="moving">Moving road</option><option value="fixed">Fixed</option><option value="none">None</option></select></Row>
      <Row label="Length" id="length"><Num id="length" value={s.size[0]} min={0.001} max={2000} unit="m" digits={L < 1 ? 3 : 2} step={0.01} onChange={(v) => place({ unit: p.unit * (v / s.size[0]) })} /></Row>
      <p className="hint">{metres(s.size[0])} long, {metres(s.size[1])} wide, {metres(s.size[2])} high{s.understanding.unitKnown ? '' : '. The file has no units, so check this.'}</p>
      <details><summary>Advanced</summary>
        <div className="buttons"><button type="button" onClick={() => place({ flipForward: !p.flipForward })}>Turn 180°</button><button type="button" onClick={() => place({ yaw: (((p.yaw ?? 0) + 90 + 180) % 360) - 180 })}>Turn 90°</button><button type="button" onClick={() => place({ flipUp: !p.flipUp })}>Flip over</button></div>
        <Row label="Up axis" id="up"><select id="up" value={p.up} onChange={(e) => { const up = e.target.value as 'x'; place({ up, forward: p.forward === up ? p.up : p.forward }); }}><option>x</option><option>y</option><option>z</option></select></Row>
        <Row label={flying ? 'Sideslip' : 'Nose up'} id="tilt"><Num id="tilt" value={flying ? p.yaw ?? 0 : p.pitch ?? 0} min={-180} max={180} unit="°" digits={1} step={0.5} onChange={(v) => place(flying ? { yaw: v } : { pitch: v })} /></Row>
        <Row label="Roll" id="roll"><Num id="roll" value={p.roll ?? 0} min={-180} max={180} unit="°" digits={1} step={0.5} onChange={(v) => place({ roll: v })} /></Row>
        {p.ground !== 'none' && <Row label="Raise by" id="clear"><Num id="clear" value={(p.clearance ?? 0) * 1000} min={0} max={L * 2000} unit="mm" onChange={(v) => place({ clearance: v / 1000 })} /></Row>}
        <Row label="Surface air" id="air"><select id="air" value={s.airflow} onChange={(e) => configure({ airflow: e.target.value as SurfaceAirflow })}><option value="auto">Auto</option><option value="smooth">Smooth (laminar)</option><option value="turbulent">Turbulent</option></select></Row>
        {p.ground === 'fixed' && <Row label="Wind near ground" id="wind"><select id="wind" value={s.wind} onChange={(e) => configure({ wind: Number(e.target.value) })}><option value={0}>Even</option><option value={0.14}>Open country</option><option value={0.25}>Town</option></select></Row>}
        <Row label="Temperature" id="temp"><Num id="temp" value={s.air.temperature} min={-60} max={60} unit="°C" onChange={(v) => configure({ air: { ...s.air, temperature: v } })} /></Row>
        <Row label="Air pressure" id="hpa"><Num id="hpa" value={s.air.pressure} min={200} max={1100} unit="hPa" onChange={(v) => configure({ air: { ...s.air, pressure: v } })} /></Row>
        <Row label="Humidity" id="rh"><Num id="rh" value={s.air.humidity} min={0} max={100} unit="%" onChange={(v) => configure({ air: { ...s.air, humidity: v } })} /></Row>
        <Row label="Reference area" id="area"><Num id="area" value={s.user.area ?? s.frontal} min={1e-8} max={1e6} unit="m²" digits={s.frontal < 0.1 ? 5 : 3} step={0.001} onChange={(v) => configure({ user: { ...s.user, area: Math.abs(v / s.frontal - 1) < 0.001 ? null : v } })} /></Row>
        <Row label="Seal gaps" id="seal"><input id="seal" type="range" min={0} max={5} value={p.seal ?? 1} onChange={(e) => place({ seal: Number(e.target.value) })} /></Row>
        {p.type === 'vehicle' && <label className="check"><input type="checkbox" checked={!!p.spinWheels} disabled={!p.wheels.length && !p.axles} onChange={(e) => place({ spinWheels: e.target.checked })} />Spin the wheels{p.wheels.length || p.axles ? '' : ' (mark them below)'}</label>}
        {p.type === 'vehicle' && !p.wheels.length && <><label className="check"><input type="checkbox" checked={!!p.axles} onChange={(e) => { const [l, w] = s.size; place(e.target.checked ? { axles: { front: l * 0.19, rear: l * 0.81, radius: l * 0.075, width: w * 0.13 }, spinWheels: true } : { axles: undefined, spinWheels: false }); }} />Wheels are part of the body</label>
          {p.axles && ([['front', 'Front axle', s.size[0]], ['rear', 'Rear axle', s.size[0]], ['radius', 'Wheel radius', s.size[2] / 2], ['width', 'Wheel width', s.size[1] / 2]] as const).map(([k, l, max]) => <Row key={k} label={l} id={`ax-${k}`}><input id={`ax-${k}`} type="range" min={max * 0.02} max={max} step={max / 200} value={p.axles![k]} onChange={(e) => place({ axles: { ...p.axles!, [k]: Number(e.target.value) } })} /></Row>)}</>}
        {s.duration > 0 && <Row label="Moment" id="time"><input id="time" type="range" min={0} max={s.duration} step={s.duration / 100} defaultValue={s.time} onPointerUp={(e) => void setTime(Number(e.currentTarget.value))} /></Row>}
        <h3>Parts <span>{s.parts.length}</span></h3>
        {!s.splitDone && <button type="button" onClick={() => void splitParts()}>Split into loose pieces</button>}
        <ul className="parts">{s.parts.slice(0, 200).map((n, i) => <li key={i} title={s.understanding!.hidden.find((h) => h.part === i)?.why}>
          <label><input type="checkbox" checked={!p.hidden.has(i)} onChange={() => toggle('hidden', i)} />{n}</label>
          {p.type === 'vehicle' && <label className="mini"><input type="checkbox" checked={p.wheels.includes(i)} onChange={() => place({ wheels: p.wheels.includes(i) ? p.wheels.filter((w) => w !== i) : [...p.wheels, i], spinWheels: true })} />wheel</label>}
          <label className="mini"><input type="checkbox" checked={!p.noSeal?.has(i)} onChange={() => toggle('noSeal', i)} />seal</label>
          {!p.wheels.includes(i) && <label className="mini"><input type="checkbox" checked={!!p.spins?.some((q) => q.part === i)} onChange={(e) => place({ spins: [...(p.spins ?? []).filter((q) => q.part !== i), ...(e.target.checked ? [{ part: i, rpm: 1000 }] : [])] })} />spin</label>}</li>)}</ul>
        {(p.spins ?? []).map((q) => <Row key={q.part} label={`${s.parts[q.part]} spin`} id={`rpm-${q.part}`}><Num id={`rpm-${q.part}`} value={q.rpm} min={-200000} max={200000} unit="rpm" onChange={(v) => place({ spins: p.spins!.map((x) => (x.part === q.part ? { ...x, rpm: v } : x)) })} /></Row>)}
      </details>
    </fieldset>
    {p.hidden.size > 0 && <p className="note">{p.hidden.size === 1 ? '1 part is' : `${p.hidden.size} parts are`} hidden. See Parts under Advanced.</p>}
    {mach > 0.3 && <p className="note warn">Above about 360 km/h, air compresses and shock waves form. Those are not simulated.</p>}
    {sensitiveToSurface(reynolds()) && <div className="note">At this size and speed, results are sensitive to surface finish. <button type="button" className="link" disabled={busy || !!s.checking} onClick={() => void runBoth()}>Run both</button> smooth and turbulent surface air to see the range.</div>}
    {s.triangles > SHOW && <p className="note">This model is very detailed, so the picture shows a simpler copy. The simulation uses the full model.</p>}
    {[...s.notes, ...s.warnings].map((w) => <p className="note" key={w}>{w}</p>)}
    <div className="go">{['running', 'paused', 'preparing'].includes(s.phase) ? <button type="button" onClick={stop}>Stop</button>
      : <button type="button" className="primary" data-testid="run" disabled={s.phase === 'opening' || !s.mlups || !!s.precise || (s.mode === 'precision' && !s.foam?.version)} onClick={() => void run()}>Run</button>}</div>
  </aside>;
}
export { clock };
