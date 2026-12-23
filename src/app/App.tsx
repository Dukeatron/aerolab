import { useEffect, useRef, useState } from 'react';
import { dynamicPressure } from '../analysis/statistics';
import { RANGE, stops } from '../render/theme';
import { usesCustom, type ViewName } from '../render/view';
import { airFrom } from '../solver/plan';
import { Compare } from './Compare';
import { Present, Show } from './Show';
import { Explorer } from './Explorer';
import { ExportSheet } from './ExportSheet';
import { exportProject } from './exports';
import { Runs, Same, Validation } from './Sheets';
import { attach, boot, frameObject, look, onThermal, openDialog, openPaths, openSample, probeAt, run, screenshot, stop, togglePause } from './engine';
import { configure } from './engine';
import { Graph } from './Graph';
import { Working } from './PrecisionPanel';
import { Results } from './Results';
import { short } from './Plot';
import { type SampleName, SAMPLES } from './samples';
import { clock, Setup } from './Setup';
import { set, useApp } from './store';

function Legend() {
  const { look: l, kmh, air } = useApp(), own = usesCustom(l) ? l.custom : null, scale = own ? (own.signed ? 'pressure' : 'speed') : ['air', 'vortices', 'wake'].includes(l.view) ? 'speed' : l.scale, [a, b] = own ? [own.lo, own.hi] : RANGE[scale], q = dynamicPressure({ speed: kmh / 3.6, area: 1, density: airFrom(air).density }), f = (v: number) => (own ? Number((v * own.k).toPrecision(3)).toLocaleString('en') : scale === 'speed' ? Math.round(v * kmh) : Math.round(v * q));
  if (l.view === 'wake') return <div className="legend" data-testid="legend"><span>Air that has lost energy</span><p>The denser the cloud, the more has been lost.</p></div>;
  return <div className="legend" data-testid="legend"><span>{own ? `${own.name}${own.unit ? `, ${own.unit}` : ''}` : scale === 'speed' ? (l.view === 'vortices' ? 'Swirling air, coloured by speed, km/h' : 'Air speed, km/h') : 'Pressure, Pa'}</span><div style={{ background: `linear-gradient(90deg, ${stops(scale, l.dark).join(',')})` }} /><span className="ends"><i>{f(a)}</i><i>{f((a + b) / 2)}</i><i>{f(b)}{!own && scale === 'speed' ? '+' : ''}</i></span></div>;
}
const VIEWS: [ViewName, string][] = [['air', 'Air'], ['slice', 'Slice'], ['surface', 'Surface'], ['vortices', 'Vortices'], ['wake', 'Wake']];
function ViewBar() {
  const { look: l, outcome, adding } = useApp(), averaged = !!outcome?.cd.blocks;
  return <div className="viewbar" role="toolbar" aria-label="View">
    <div className="seg" role="group" aria-label="View">{VIEWS.map(([v, n], i) => <button type="button" key={v} aria-pressed={l.view === v} title={`Key ${i + 1}`} onClick={() => look({ view: v })}>{n}</button>)}</div>
    {!outcome?.precision && <div className="seg" role="group" aria-label="Time">{[false, true].map((v) => <button type="button" key={String(v)} aria-pressed={l.average === v} disabled={v && !averaged} title={v && !averaged ? 'Available once the flow has settled' : ''} onClick={() => look({ average: v })}>{v ? 'Average' : 'Live'}</button>)}</div>}
    {(l.view === 'slice' || l.view === 'surface') && <select aria-label="Colour by" value={usesCustom(l) ? 'own' : l.scale} onChange={(e) => (e.target.value === 'own' ? undefined : look({ scale: e.target.value as 'speed', custom: null }))}><option value="speed">{l.view === 'surface' ? 'Air speed near the surface' : 'Speed'}</option><option value="pressure">Pressure</option>{usesCustom(l) && <option value="own">{l.custom!.name}</option>}</select>}
    {l.view === 'slice' && <>
      <select aria-label="Slice direction" value={l.axis} onChange={(e) => look({ axis: Number(e.target.value) as 0, at: 0.5 })}><option value={1}>Side</option><option value={2}>Top</option><option value={0}>Across</option></select>
      <input aria-label="Slice position" type="range" min={0.005} max={0.995} step={0.005} value={l.at} onChange={(e) => look({ at: Number(e.target.value) })} />
      <input aria-label="Turn the slice" title="Turn the slice" className="mid" type="range" min={-80} max={80} step={5} value={l.tilt} onChange={(e) => look({ tilt: Number(e.target.value) })} /><button type="button" className="solid" aria-pressed={adding} onClick={() => set({ adding: !adding })}>{adding ? 'Click the slice' : 'Add probe'}</button></>}
    {l.view === 'iso' && l.custom && <label className="check pill">{l.custom.name}: {short(l.level * l.custom.k)} {l.custom.unit}<input aria-label="Outline level" type="range" min={l.custom.lo} max={l.custom.hi} step={(l.custom.hi - l.custom.lo) / 200} value={l.level} onChange={(e) => look({ level: Number(e.target.value) })} /></label>}
    {l.view === 'air' && <><label className="check pill"><input type="checkbox" checked={l.rake !== null} onChange={(e) => look({ rake: e.target.checked ? 0.6 : null })} />Smoke streams</label>{l.rake !== null && <input aria-label="Smoke height" type="range" min={0.02} max={1.4} step={0.02} value={l.rake} onChange={(e) => look({ rake: Number(e.target.value) })} />}</>}
    {l.view === 'air' && <select aria-label="Particles" value={l.particles} onChange={(e) => look({ particles: Number(e.target.value) })}><option value={50000}>50,000 particles</option><option value={80000}>80,000 particles</option><option value={200000}>200,000 particles</option></select>}
  </div>;
}
function Viewport() {
  const ref = useRef<HTMLCanvasElement>(null), { phase, busy, gpu, adding } = useApp(), usable = gpu?.ok === true;
  useEffect(() => { if (usable) return attach(ref.current!); return undefined; }, [usable]);
  return <main className="view">
    <canvas ref={ref} aria-label="3D view" className={adding ? 'aim' : ''} onClick={(e) => { if (adding && !probeAt(e.clientX, e.clientY)) set({ notice: 'Click on the slice to place a probe.' }); }} />
    {phase === 'empty' && <div className="empty"><h1>Drop a 3D model here</h1><p>STL, OBJ, GLB, STEP, FBX and many more. Or <button type="button" className="link" onClick={() => void openDialog()}>choose a file</button>.</p>
      <div className="samples"><span>Try a sample</span>{(Object.keys(SAMPLES) as SampleName[]).map((n) => <button type="button" key={n} disabled={!usable} onClick={() => void openSample(n)}>{n}</button>)}</div></div>}
    {gpu && !gpu.ok && <div className="empty" data-testid="no-gpu"><h1>AeroLab needs a graphics processor it can use</h1><p>{gpu.reason?.replace(/\.?$/, ".")} Update macOS, then open AeroLab again.</p></div>}
    {busy && <div className="busy" role="status">{busy}…</div>}
    {['running', 'paused', 'finished', 'failed'].includes(phase) && <><Legend /><ViewBar /></>}
    {phase !== 'empty' && gpu?.ok && <div className="wind"><span>Airflow</span><i aria-hidden="true">→</i></div>}
  </main>;
}
function Bottom() {
  const s = useApp(); if (!['running', 'paused', 'finished', 'failed'].includes(s.phase)) return null; const live = s.phase === 'running' || s.phase === 'paused';
  return <footer className="bottom"><div className="transport">
    {live ? <button type="button" data-testid="pause" onClick={togglePause}>{s.phase === 'paused' ? 'Resume' : 'Pause'}</button> : <strong>{s.phase === 'finished' ? 'Finished' : 'Stopped'}</strong>}
    <progress value={s.progress} max={1} aria-label="Progress" data-testid="progress" />
    <span data-testid="time">{live ? `${Math.floor(s.progress * 100)}%${s.secondsLeft ? `, ${clock(s.secondsLeft)} left` : ''}` : 'Move the view or slice at any time.'}</span>
    {live && <label className="check"><input type="checkbox" checked={s.turbo} onChange={(e) => configure({ turbo: e.target.checked })} />Turbo (less smooth)</label>}
  </div><Graph dark={s.look.dark} /></footer>;
}
const HELP: [string, string][] = [['Space', 'Pause or resume'], ['1 to 5', 'Air, Slice, Surface, Vortices, Wake'], ['F', 'Frame the object'], ['S', 'Save a picture'], ['Two fingers or drag', 'Turn the view'], ['Pinch or wheel', 'Zoom'], ['Shift + two fingers', 'Move the view'], ['?', 'Show this list']];

export function App() {
  const s = useApp(), [over, setOver] = useState(false), [help, setHelp] = useState(false);
  useEffect(() => {
    void boot();
    const dark = matchMedia('(prefers-color-scheme: dark)'), theme = (): void => look({ dark: dark.matches }); theme(); dark.addEventListener('change', theme);
    const shot = (): void => void screenshot(document.querySelector('canvas')!);
    const off = [window.aero.onOpen((p) => void openPaths(p)), window.aero.onThermal(onThermal), window.aero.onMenu((c) => { if (c === 'open') void openDialog(); if (c === 'frame') frameObject(); if (c === 'screenshot') shot(); if (c === 'help') setHelp(true); if (c === 'export') set({ sheet: 'export' }); if (c === 'present') set({ sheet: 'present' }); if (c === 'save') void exportProject(); if (c === 'validation') set({ sheet: 'validation' }); })];
    const key = (e: KeyboardEvent): void => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest('input, select, textarea') || (e.key === ' ' && (e.target as HTMLElement).closest('button, summary'))) return;
      const act: Record<string, () => void> = { ' ': togglePause, ...Object.fromEntries(VIEWS.map(([v], i) => [i + 1, () => look({ view: v })])), f: frameObject, s: shot, '?': () => setHelp((h) => !h), Escape: () => { setHelp(false); set({ sheet: '', same: null }); } };
      const a = act[e.key.toLowerCase()] ?? act[e.key]; if (a) { e.preventDefault(); a(); }
    };
    addEventListener('keydown', key); return () => { dark.removeEventListener('change', theme); removeEventListener('keydown', key); for (const f of off) f(); };
  }, []);
  const drop = (e: React.DragEvent): void => { e.preventDefault(); setOver(false); const p = [...e.dataTransfer.files].map((f) => window.aero.pathOf(f)).filter(Boolean); if (p.length) void openPaths(p); };
  return <div className={`app ${over ? 'over' : ''}`} data-phase={s.phase} data-fps={s.fps.toFixed(0)} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={(e) => { if (!e.relatedTarget) setOver(false); }} onDrop={drop}>
    <header className="top"><strong>AeroLab</strong>{s.name && <span>{s.name}</span>}<div className="spacer" /><button type="button" onClick={() => set({ sheet: s.sheet === 'runs' ? '' : 'runs' })}>Saved runs</button><button type="button" onClick={() => set({ sheet: 'compare', compare: s.compare.length ? s.compare : s.runId ? [s.runId] : [] })}>Compare</button><button type="button" onClick={() => set({ sheet: 'export' })}>Export</button><button type="button" onClick={() => set({ sheet: 'present' })}>Present</button><button type="button" onClick={() => void openDialog()}>Open…</button></header>
    <div className="work">{s.phase !== 'empty' && <Setup />}<Viewport />{s.phase !== 'empty' && (s.precise ? <Working /> : <Results />)}</div>
    <Bottom />
    {s.notice && <div className="toast" role="status">{s.notice}<button type="button" onClick={() => set({ notice: '' })}>OK</button></div>}
    {s.error && <div className="toast bad" role="alert" data-testid="error"><div><b>{s.error.message}</b><p>{s.error.fix}</p></div><button type="button" onClick={() => set({ error: null })}>OK</button></div>}
    {s.sheet === 'data' && <Explorer />}{s.sheet === 'compare' && <Compare />}{s.sheet === 'export' && <ExportSheet />}{s.sheet === 'present' && <Present />}{s.show && <Show id={s.show.run} loop={s.show.loop} />}{s.sheet === 'runs' && <Runs />}{s.sheet === 'validation' && <Validation />}<Same />
    {s.checking && <div className="checking" role="status">{s.checking}<button type="button" onClick={stop}>Stop</button></div>}
    {s.askBattery && <div className="sheet" role="dialog" aria-label="On battery"><div><h2>Run on battery?</h2><p>This run takes more than 10 minutes and uses a lot of power. You can plug in first.</p><div className="buttons"><button type="button" onClick={() => set({ askBattery: false })}>Not now</button><button type="button" className="primary" onClick={() => void run(true)}>Run anyway</button></div></div></div>}
    {help && <div className="sheet" role="dialog" aria-label="Help" onClick={() => setHelp(false)}><div><h2>Keys and gestures</h2><dl className="keys">{HELP.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></div></div>}
  </div>;
}
