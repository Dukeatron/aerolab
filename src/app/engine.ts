// Runs everything that is not React: opening models, the solver loop, and drawing.
import type { ImportReply } from '../../electron/import-helper';
import { coefficient, DISCARD, estimate } from '../analysis/statistics';
import { CylinderGeometry } from 'three';
import { axleCylinders, defaults, type Placed, type Placement } from '../geometry/place';
import { maximumN, MEMORY_SHARE, type Preset, PRESETS, runSeconds, type Tunnel, tunnel } from '../geometry/tunnel';
import type { ImportedModel } from '../import/types';
import { FlowField } from '../render/field';
import { type Look, View } from '../render/view';
import { ATTEMPTS, HealthCheck, SPEED_LIMIT } from '../solver/health';
import { type ForceSample, LbmSolver } from '../solver/lbm';
import { AIR, planRun } from '../solver/plan';
import { wallModelFor } from '../solver/settings';
import type { Answer, Ask, Loaded, Shape } from './geometry.worker';
import { getDevice, runBenchmark, startGpu } from './gpu';
import { type SampleName, SAMPLES } from './samples';
import { get, set } from './store';

const RUN_LENGTH = 12;             // body lengths of flow
const CHECK_EVERY = 200;           // steps between stability checks

let worker: Worker | null = null, nextId = 0, source: { model: ImportedModel; name: string; paths: string[] } | null = null;
const waiting = new Map<number, { ok: (a: Answer) => void; bad: (e: Error) => void }>();
function ask<T extends Answer>(a: Ask, move: Transferable[] = []): Promise<T> {
  if (!worker) {
    worker = new Worker(new URL('./geometry.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; out?: Answer; error?: string }>) => { const w = waiting.get(e.data.id); waiting.delete(e.data.id); if (e.data.out) w?.ok(e.data.out); else w?.bad(new Error(e.data.error)); };
    worker.onerror = (e) => { for (const w of waiting.values()) w.bad(new Error(e.message || 'The geometry worker stopped')); waiting.clear(); worker = null; };
  }
  const id = nextId++; return new Promise((ok, bad) => { waiting.set(id, { ok: ok as (x: Answer) => void, bad }); worker!.postMessage({ id, ask: a }, move); });
}

let view: View | null = null, solver: LbmSolver | null = null, field: FlowField | null = null, token = 0, dirty = false, sliceMs = 12, heat = 1;
export const history = { t: [] as number[], cd: [] as number[], cl: [] as number[], cs: [] as number[] };
const fail = (message: string, fix = ''): void => set({ error: { message, fix } });

export async function boot(): Promise<void> {
  const info = await window.aero.info(); set({ info });
  const gpu = await startGpu(); set({ gpu });
  if (!gpu.ok) { window.aero.gpuReport({ ...gpu }); return; }
  void (await getDevice()).lost.then((l) => { if (l.reason !== 'destroyed') { token++; set({ phase: 'failed' }); fail('The graphics processor stopped responding, so the run ended.', 'Quit and reopen AeroLab. Your settings are kept until you do.'); } });
  const key = `speed:${info.chip}`, known = Number(localStorage.getItem(key));
  if (known > 0 && !info.reportOnly) set({ mlups: known }); else { const m = await runBenchmark(); localStorage.setItem(key, String(m)); set({ mlups: m }); gpu.mlups = m; }
  window.aero.gpuReport({ ...gpu, mlups: get().mlups });
}

/** Starts drawing into a canvas. Returns a function that stops. */
export function attach(canvas: HTMLCanvasElement): () => void {
  let live = true, last = performance.now(), slow = 0, n = 0, since = last;
  void getDevice().then((d) => {
    if (!live) return; view = new View(d, canvas); if (shape) view.setShape(shape.positions, shape.index, shape.size, true); showWheels(); showFlow();
    const tick = (): void => {
      if (!live || !view) return;
      const now = performance.now(), dt = now - last; last = now; n++;
      if (now - since > 1000) {
        const fps = (n * 1000) / (now - since); n = 0; since = now; set({ fps });
        // Give up some sharpness before giving up smoothness.
        slow = fps < 33 && get().phase === 'running' ? slow + 1 : 0; if (slow >= 2 && view.quality > 0.5) { view.quality -= 0.25; slow = 0; }
        if (get().phase !== 'running' && view.quality < 1) view.quality = 1;
      }
      canvas.parentElement?.style.setProperty('--wind', `${view.camera.windAngle()}deg`);
      if (dt < 1000) view.draw(get().look, dirty); dirty = false;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }).catch((e: Error) => fail(e.message));
  return () => { live = false; view?.dispose(); view = null; };
}
export const frameObject = (): void => view?.frame();
let shape: Shape | null = null, placed: { p: Placed; ground: Placement['ground'] } | null = null;
function showFlow(): void { view?.setFlow(field, placed ? { cell: placed.p.tunnel.cell, shift: placed.p.shift, dims: placed.p.tunnel.dims, ground: placed.ground } : undefined); view?.setSealed(placed?.p.sealed ?? null); dirty = true; }
function clearFlow(): void { token++; field?.dispose(); solver?.dispose(); field = null; solver = null; placed = null; showFlow(); }

async function adopt(model: ImportedModel, name: string, paths: string[], split = false): Promise<void> {
  source = { model, name, paths };
  const u = await ask<Loaded>({ kind: 'load', model, name, split }), p = defaults(u.understanding);
  clearFlow(); for (const k of Object.values(history)) k.length = 0;
  const len = model.notes.map((x) => /of ([\d.]+) s\.$/.exec(x)?.[1]).find(Boolean);
  set({ name: name.replace(/\.[a-z0-9]+$/i, ''), understanding: u.understanding, parts: u.names, notes: model.notes, placement: p, kmh: u.understanding.speed, outcome: null, stale: false, progress: 0, notice: '', splitDone: split, duration: Number(len ?? 0) });
  await rearrange(true); set({ phase: 'ready', busy: '' });
}
async function rearrange(reframe: boolean): Promise<void> {
  const p = get().placement; if (!p) return;
  shape = await ask<Shape>({ kind: 'arrange', placement: p });
  view?.setShape(shape.positions, shape.index, shape.size, reframe);
  showWheels(); set({ size: shape.size, frontal: shape.frontal, warnings: shape.warnings, triangles: shape.triangles });
}
function showWheels(): void {
  const p = get().placement; if (!shape || !p) return; const out: number[] = [];
  if (p.type === 'vehicle' && p.axles && !p.wheels.length) for (const w of axleCylinders(p.axles, shape.size)) out.push(...new CylinderGeometry(w.radius * 1.03, w.radius * 1.03, w.width * 1.05, 40).toNonIndexed().translate(...w.center).getAttribute('position').array);
  view?.setWheels(Float32Array.from(out));
}
async function opening(name: string, work: () => Promise<void>): Promise<void> {
  if (get().phase === 'opening') return; const before = get().phase; stop();
  set({ phase: 'opening', busy: `Opening ${name}`, error: null });
  try { await work(); } catch (e) { set({ phase: before === 'empty' ? 'empty' : 'ready', busy: '' }); if (e instanceof Refused) fail(e.message, e.fix); else fail('This model could not be prepared.', e instanceof Error ? e.message : String(e)); }
}
class Refused extends Error { constructor(m: string, readonly fix: string) { super(m); } }
const take = (r: ImportReply): ImportedModel => { if (!r.ok) throw new Refused(r.message, r.fix); return r.model; };
export const openPaths = (paths: string[], time = 0): Promise<void> => opening(paths[0]!.split('/').pop()!, async () => { const m = take(await window.aero.importPaths(paths, { time })); set({ time }); await adopt(m, paths[0]!.split('/').pop()!, paths); });
export const openSample = (n: SampleName): Promise<void> => opening(n, () => adopt(SAMPLES[n](), n, []));
export const openDialog = async (): Promise<void> => { const p = await window.aero.chooseFiles(); if (p.length) await openPaths(p); };
export const splitParts = (): Promise<void> => opening(get().name, () => adopt(source!.model, source!.name, source!.paths, true));
export const setTime = (t: number): Promise<void> => (source?.paths.length ? openPaths(source.paths, t) : Promise.resolve());

let pending = 0;
/** Changes how the object stands. Needs a new run, so any finished result is marked as old. */
export function place(change: Partial<Placement>): void {
  const p = get().placement; if (!p) return; const s = get();
  if (field) clearFlow(); set({ placement: { ...p, ...change }, stale: s.outcome !== null, phase: s.phase === 'finished' || s.phase === 'failed' ? 'ready' : s.phase });
  clearTimeout(pending); pending = window.setTimeout(() => void rearrange(false).catch((e: Error) => fail('The object could not be turned.', e.message)), 60);
}
export function setSpeed(kmh: number): void { set({ kmh }); judge(); }
export function configure(c: Partial<Pick<ReturnType<typeof get>, 'preset' | 'airflow' | 'turbo'>>): void { set(c); judge(); }
export const look = (l: Partial<Look>): void => { set({ look: { ...get().look, ...l } }); dirty = true; };

export const reynolds = (kmh = get().kmh): number => ((kmh / 3.6) * Math.max(...get().size)) / AIR.viscosity;
/** Forces rescale with speed while the surface airflow stays the same kind (SPEC 7). */
function judge(): void {
  const s = get(), o = s.outcome; if (!o) return; const Re = reynolds();
  const sameAir = Re === o.Re || (Re >= 1e4 && o.Re >= 1e4 && (Re >= 3e5) === (o.Re >= 3e5) && wallModelFor(s.airflow, Re) === o.wallModel);
  set({ stale: !field || !sameAir || gridOf(s.preset) !== o.N });
}
export const tunnelFor = (N: number): Tunnel => { const s = get(); return tunnel(s.size, s.frontal, N, s.placement?.ground ?? 'none', s.placement?.clearance ?? 0); };
export const fits = (N: number): boolean => { const s = get(), t = tunnelFor(N); return t.bytes <= MEMORY_SHARE * (s.info?.totalMemory ?? 8 * 2 ** 30) && t.cells * 14 <= (s.gpu?.maxBinding ?? Infinity) * 64; };
export const gridOf = (p: Preset): number => (p === 'Maximum' ? maximumN(tunnelFor, get().info?.totalMemory ?? 8 * 2 ** 30) : PRESETS[p]);
export const secondsFor = (N: number): number => runSeconds(tunnelFor(N), 0.1, Math.max(50, get().mlups * 0.7)); // drawing takes the rest

export function togglePause(): void { const p = get().phase; if (p === 'running') set({ phase: 'paused' }); else if (p === 'paused') { set({ phase: 'running' }); wake?.(); } }
let wake: (() => void) | null = null;
export function stop(): void { const p = get().phase; if (p !== 'running' && p !== 'paused' && p !== 'preparing') return; token++; wake?.(); window.aero.running(false); window.aero.progress(-1); set({ phase: get().outcome ? 'finished' : 'ready', busy: '' }); }

export async function run(sure = false): Promise<void> {
  const s = get(); if (!s.placement || !['ready', 'finished', 'failed'].includes(s.phase)) return;
  let N = gridOf(s.preset); if (!fits(N)) { N = Math.min(N, maximumN(tunnelFor, s.info?.totalMemory ?? 8 * 2 ** 30)); if (N < PRESETS.Preview) { fail('There is not enough memory for even the Preview grid.', 'Close other apps, or test a smaller part of the model.'); return; } }
  if (!sure && s.info && secondsFor(N) > 600 && (await window.aero.info()).onBattery) { set({ askBattery: true }); return; }
  clearTimeout(pending); const me = ++token; field?.dispose(); solver?.dispose(); field = null; solver = null; placed = null; showFlow();
  set({ phase: 'preparing', busy: 'Placing the object in the tunnel', askBattery: false, error: null, notice: '', outcome: null, stale: false, progress: 0 });
  window.aero.running(true);
  try {
    await rearrange(false);
    const p = get().placement!, plan = planRun(Math.max(...get().size), s.kmh, N, p.ground, s.airflow), g = await ask<Placed>({ kind: 'voxelize', placement: p, N, U: plan.U });
    if (me !== token) return; const device = await getDevice(), areaCells = get().frontal / g.tunnel.cell ** 2;
    if (!(areaCells > 0) || !g.model.boundary.length) { throw new Refused('The object is too thin to appear on this grid.', 'Choose a finer grid.'); }
    placed = { p: g, ground: p.ground }; set({ tunnel: g.tunnel, warnings: g.sealed.length ? [...g.warnings, `${g.sealed.length.toLocaleString('en')} cells of narrow gap were closed, shown in orange. Change Seal gaps under Advanced.`] : g.warnings });
    const about = { kmh: s.kmh, Re: plan.Re, N, airflow: s.airflow, wallModel: plan.wallModel, area: get().frontal, blockage: g.tunnel.blockage, type: p.type };
    for (const a of ATTEMPTS) {
      for (const k of Object.values(history)) k.length = 0;
      field?.dispose(); solver?.dispose(); field = null; solver = await LbmSolver.create(device, g.model, { ...plan, ...a.settings }); if (me !== token) { solver.dispose(); solver = null; return; }
      field = new FlowField(solver); showFlow(); set({ phase: 'running', busy: '', notice: a.tell });
      const ok = await loop(me, solver, field, areaCells, about); if (me !== token) return;
      if (ok) { set({ phase: 'finished', progress: 1 }); window.aero.running(false); window.aero.progress(-1); window.aero.notify('Run finished', `${get().name}: the results are ready.`); return; }
    }
    set({ phase: 'failed' }); fail('This run became unstable, so it was stopped. The last picture is kept.', 'Try another grid, or a lower speed.');
  } catch (e) {
    if (me !== token) return; set({ phase: 'ready', busy: '' });
    if (e instanceof Refused) fail(e.message, e.fix); else fail('The run could not start.', e instanceof Error ? e.message : String(e));
  }
  window.aero.running(false); window.aero.progress(-1);
}

async function loop(me: number, q: LbmSolver, f: FlowField, area: number, about: Omit<NonNullable<ReturnType<typeof get>['outcome']>, 'cd' | 'cl' | 'cs' | 'now'>): Promise<boolean> {
  const { U } = q.settings, N = q.model.N, total = Math.ceil((RUN_LENGTH * N) / U / 2) * 2, health = new HealthCheck(q);
  let pairs = 1, checked = 0, sampled = 0, shown = 0, rate = 0;
  q.onForces = (s: ForceSample) => { const [x, y, z] = s.total.force; history.t.push((s.step * U) / N); history.cd.push(coefficient(x, U, area)); history.cs.push(coefficient(y, U, area)); history.cl.push(coefficient(z, U, area)); };
  const publish = (): void => {
    const h = history, i = h.t.length - 1; if (i < 0) return;
    set({ progress: q.steps / total, secondsLeft: rate ? (total - q.steps) / rate : 0, outcome: { ...about, cd: estimate(h.t, h.cd), cl: estimate(h.t, h.cl, 0.01), cs: estimate(h.t, h.cs, 0.01), now: { cd: h.cd[i]!, cl: h.cl[i]!, cs: h.cs[i]! } } });
    window.aero.progress(q.steps / total);
  };
  try {
    while (q.steps < total) {
      if (get().phase === 'paused') { await new Promise<void>((r) => { wake = r; }); wake = null; }
      if (me !== token) return false;
      const t = performance.now(), n = Math.min(pairs, (total - q.steps) / 2); await q.slice(n); if (me !== token) return false;
      const ms = performance.now() - t, want = (get().turbo ? 50 : sliceMs) * heat; pairs = Math.max(1, Math.min(64, Math.round(n * Math.min(2, want / Math.max(ms, 0.5)))));
      rate = rate ? rate * 0.97 + 0.03 * ((2000 * n) / ms) : (2000 * n) / ms; dirty = true;
      if ((q.steps * U) / N > DISCARD && q.steps - sampled >= 10) { f.accumulate(); sampled = q.steps; }
      if (q.steps - checked >= CHECK_EVERY) { checked = q.steps; if (!((await health.maxSpeed()) <= SPEED_LIMIT)) return false; }
      if (heat < 1) await new Promise((r) => setTimeout(r, want));   // let the chip rest between slices
      if (performance.now() - shown > 250) { shown = performance.now(); publish(); }
    }
    publish(); return (await health.maxSpeed()) <= SPEED_LIMIT;
  } finally { health.dispose(); }
}

export function onThermal(state: string): void {
  heat = state === 'serious' ? 0.5 : 1;
  if (state === 'serious') set({ notice: 'Slowed to keep your Mac cool' });
  if (state === 'critical' && get().phase === 'running') { togglePause(); set({ notice: 'Paused because your Mac is too hot. Resume when it has cooled down.' }); }
}
export async function screenshot(canvas: HTMLCanvasElement): Promise<void> {
  if (!view) return; view.draw(get().look, false);
  const b = await new Promise<Blob | null>((r) => canvas.toBlob(r)); if (b) await window.aero.saveFile(`${get().name || 'AeroLab'}.png`, new Uint8Array(await b.arrayBuffer()));
}
