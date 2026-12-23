import { useEffect, useRef, useState } from 'react';
import { dynamicPressure } from '../analysis/statistics';
import { RANGE, stops } from '../render/theme';
import { AIR } from '../solver/plan';
import { attach, boot, frameObject, look, onThermal, openDialog, openPaths, openSample, run, screenshot, togglePause } from './engine';
import { configure } from './engine';
import { Graph } from './Graph';
import { Results } from './Results';
import { type SampleName, SAMPLES } from './samples';
import { clock, Setup } from './Setup';
import { set, useApp } from './store';

function Legend() {
  const { look: l, kmh } = useApp(), scale = l.view === 'air' ? 'speed' : l.scale, [a, b] = RANGE[scale], q = dynamicPressure({ speed: kmh / 3.6, area: 1, density: AIR.density }), f = (v: number) => (scale === 'speed' ? Math.round(v * kmh) : Math.round(v * q));
  return <div className="legend" data-testid="legend"><span>{scale === 'speed' ? 'Air speed, km/h' : 'Pressure, Pa'}</span><div style={{ background: `linear-gradient(90deg, ${stops(scale, l.dark).join(',')})` }} /><span className="ends"><i>{f(a)}</i><i>{f((a + b) / 2)}</i><i>{f(b)}{scale === 'speed' ? '+' : ''}</i></span></div>;
}
function ViewBar() {
  const { look: l, outcome } = useApp(), averaged = !!outcome?.cd.blocks;
  return <div className="viewbar" role="toolbar" aria-label="View">
    <div className="seg" role="group" aria-label="View">{(['air', 'slice'] as const).map((v, i) => <button type="button" key={v} aria-pressed={l.view === v} title={`Key ${i + 1}`} onClick={() => look({ view: v })}>{v === 'air' ? 'Air' : 'Slice'}</button>)}</div>
    <div className="seg" role="group" aria-label="Time">{[false, true].map((v) => <button type="button" key={String(v)} aria-pressed={l.average === v} disabled={v && !averaged} title={v && !averaged ? 'Available once the flow has settled' : ''} onClick={() => look({ average: v })}>{v ? 'Average' : 'Live'}</button>)}</div>
    {l.view === 'slice' && <>
      <select aria-label="Colour by" value={l.scale} onChange={(e) => look({ scale: e.target.value as 'speed' })}><option value="speed">Speed</option><option value="pressure">Pressure</option></select>
      <select aria-label="Slice direction" value={l.axis} onChange={(e) => look({ axis: Number(e.target.value) as 0, at: 0.5 })}><option value={1}>Side</option><option value={2}>Top</option><option value={0}>Across</option></select>
      <input aria-label="Slice position" type="range" min={0.005} max={0.995} step={0.005} value={l.at} onChange={(e) => look({ at: Number(e.target.value) })} /></>}
    {l.view === 'air' && <select aria-label="Particles" value={l.particles} onChange={(e) => look({ particles: Number(e.target.value) })}><option value={50000}>50,000 particles</option><option value={80000}>80,000 particles</option><option value={200000}>200,000 particles</option></select>}
  </div>;
}
function Viewport() {
  const ref = useRef<HTMLCanvasElement>(null), { phase, busy, gpu } = useApp(), usable = gpu?.ok === true;
  useEffect(() => { if (usable) return attach(ref.current!); return undefined; }, [usable]);
  return <main className="view">
    <canvas ref={ref} aria-label="3D view" />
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
const HELP: [string, string][] = [['Space', 'Pause or resume'], ['1, 2', 'Air, Slice'], ['F', 'Frame the object'], ['S', 'Save a picture'], ['Two fingers or drag', 'Turn the view'], ['Pinch or wheel', 'Zoom'], ['Shift + two fingers', 'Move the view'], ['?', 'Show this list']];

export function App() {
  const s = useApp(), [over, setOver] = useState(false), [help, setHelp] = useState(false);
  useEffect(() => {
    void boot();
    const dark = matchMedia('(prefers-color-scheme: dark)'), theme = (): void => look({ dark: dark.matches }); theme(); dark.addEventListener('change', theme);
    const shot = (): void => void screenshot(document.querySelector('canvas')!);
    const off = [window.aero.onOpen((p) => void openPaths(p)), window.aero.onThermal(onThermal), window.aero.onMenu((c) => { if (c === 'open') void openDialog(); if (c === 'frame') frameObject(); if (c === 'screenshot') shot(); if (c === 'help') setHelp(true); })];
    const key = (e: KeyboardEvent): void => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest('input, select, textarea') || (e.key === ' ' && (e.target as HTMLElement).closest('button, summary'))) return;
      const act: Record<string, () => void> = { ' ': togglePause, 1: () => look({ view: 'air' }), 2: () => look({ view: 'slice' }), f: frameObject, s: shot, '?': () => setHelp((h) => !h), Escape: () => setHelp(false) };
      const a = act[e.key.toLowerCase()] ?? act[e.key]; if (a) { e.preventDefault(); a(); }
    };
    addEventListener('keydown', key); return () => { dark.removeEventListener('change', theme); removeEventListener('keydown', key); for (const f of off) f(); };
  }, []);
  const drop = (e: React.DragEvent): void => { e.preventDefault(); setOver(false); const p = [...e.dataTransfer.files].map((f) => window.aero.pathOf(f)).filter(Boolean); if (p.length) void openPaths(p); };
  return <div className={`app ${over ? 'over' : ''}`} data-phase={s.phase} data-fps={s.fps.toFixed(0)} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={(e) => { if (!e.relatedTarget) setOver(false); }} onDrop={drop}>
    <header className="top"><strong>AeroLab</strong>{s.name && <span>{s.name}</span>}<div className="spacer" /><button type="button" onClick={() => void openDialog()}>Open…</button></header>
    <div className="work">{s.phase !== 'empty' && <Setup />}<Viewport />{s.phase !== 'empty' && <Results />}</div>
    <Bottom />
    {s.notice && <div className="toast" role="status">{s.notice}<button type="button" onClick={() => set({ notice: '' })}>OK</button></div>}
    {s.error && <div className="toast bad" role="alert" data-testid="error"><div><b>{s.error.message}</b><p>{s.error.fix}</p></div><button type="button" onClick={() => set({ error: null })}>OK</button></div>}
    {s.askBattery && <div className="sheet" role="dialog" aria-label="On battery"><div><h2>Run on battery?</h2><p>This run takes more than 10 minutes and uses a lot of power. You can plug in first.</p><div className="buttons"><button type="button" onClick={() => set({ askBattery: false })}>Not now</button><button type="button" className="primary" onClick={() => void run(true)}>Run anyway</button></div></div></div>}
    {help && <div className="sheet" role="dialog" aria-label="Help" onClick={() => setHelp(false)}><div><h2>Keys and gestures</h2><dl className="keys">{HELP.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></div></div>}
  </div>;
}
