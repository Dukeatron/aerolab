// Runs everything that is not React: opening models, the solver loop, and drawing.
import type { ImportReply } from '../../electron/import-helper';
import { coefficient, DISCARD, estimate } from '../analysis/statistics';
import { CylinderGeometry, SphereGeometry } from 'three';
import { axleCylinders, defaults, type Placed, type Placement } from '../geometry/place';
import { maximumN, MEMORY_SHARE, type Preset, PRESETS, runSeconds, type Tunnel, tunnel } from '../geometry/tunnel';
import type { ImportedModel } from '../import/types';
import { type FlowSource, FlowField, readTexture, StoredFlow } from '../render/field';
import { type FlowPlace, type Look, View } from '../render/view';
import type { RunData, RunMeta } from '../analysis/run';
import { collect, describe, HistoryLog } from '../record/collect';
import { Recorder } from '../record/recorder';
import { historyFile, metaFile } from '../record/store';
import { keepModel, newId, read, readModel, refresh, save, settingsKey } from './library';
import { loadChecks } from './checks';
import { loadSweeps } from './sweeps';
import { SNAPSHOTS, snapshotPlan } from './storage';
import { ATTEMPTS, HealthCheck, SPEED_LIMIT } from '../solver/health';
import { type ForceSample, LbmSolver } from '../solver/lbm';
import { airFrom, planRun } from '../solver/plan';
import { SOLVER_VERSION } from '../analysis/run';
import { pack } from '../record/store';
import { wallModelFor } from '../solver/settings';
import type { Loaded, Shape } from './geometry.worker';
import { ask } from './worker';
import { KERNELS } from '../solver/benchmark';
import { getDevice, runBenchmark, startGpu } from './gpu';
import { type SampleName, SAMPLES } from './samples';
import { get, set } from './store';

const RUN_LENGTH = 12;             // body lengths of flow
const CHECK_EVERY = 200;           // steps between stability checks
const MOVING = 1000 / 30;          // least time between new pictures of the air during a run, ms

let source: { model: ImportedModel; name: string; paths: string[] } | null = null;
let view: View | null = null, solver: LbmSolver | null = null, rec: Recorder | null = null, field: FlowSource | null = null, latest: RunData | null = null, token = 0, /** The air has moved on, or must be drawn afresh at once. */ dirty: boolean | 'now' = false, stepMs = 0, sliceMs = 12, heat = 1;
export const history = { /** Iteration of each point, for Precision runs only. */ it: [] as number[], t: [] as number[], cd: [] as number[], cl: [] as number[], cs: [] as number[] };
const fail = (message: string, fix = ''): void => set({ error: { message, fix } });

export async function boot(): Promise<void> {
  const info = await window.aero.info(); set({ info }); void refresh().then(loadChecks).then(loadSweeps).catch(() => undefined);
  const gpu = await startGpu(); set({ gpu });
  if (!gpu.ok) { window.aero.gpuReport({ ...gpu }); return; }
  void (await getDevice()).lost.then((l) => { if (l.reason !== 'destroyed') { token++; set({ phase: 'failed' }); fail('The graphics processor stopped responding, so the run ended.', 'Quit and reopen AeroLab. Your settings are kept until you do.'); } });
  const key = `speed:${info.chip}:${KERNELS}`, known = Number(localStorage.getItem(key));
  if (known > 0 && !info.reportOnly) set({ mlups: known }); else { const m = await runBenchmark(); localStorage.setItem(key, String(m)); set({ mlups: m }); gpu.mlups = m; }
  window.aero.gpuReport({ ...gpu, mlups: get().mlups });
}

/** Starts drawing into a canvas. Returns a function that stops. */
export function attach(canvas: HTMLCanvasElement): () => void {
  let live = true, last = performance.now(), slow = 0, n = 0, since = last, drawn = 0, renewed = 0, sharp = 1;
  void getDevice().then((d) => {
    if (!live) return; view = new View(d, canvas); if (shape) view.setShape(shape.positions, shape.index, shape.size, true); showWheels(); showFlow();
    const tick = (): void => {
      if (!live || !view) return;
      const now = performance.now(), dt = now - last; last = now; // Cloud views cost the chip far more than the others, so during a run they get a smaller share and the solver keeps its speed.
      const solving = get().phase === 'running', cloud = solving && ['vortices', 'wake', 'iso'].includes(get().look.view), turbo = solving && get().turbo;
      if (now - since > 1000) {
        const fps = (n * 1000) / (now - since); n = 0; since = now; set({ fps });
        // Give up some sharpness before giving up smoothness.
        slow = fps < (turbo ? 20 : cloud ? 25 : 33) && solving ? slow + 1 : 0; if (slow >= 2 && sharp > 0.5) { sharp -= 0.25; slow = 0; }
        if (!solving) sharp = 1;
      }
      canvas.parentElement?.style.setProperty('--wind', `${view.camera.windAngle()}deg`);
      if (dt < 1000 && !get().show && (!(cloud || turbo) || now - drawn > (turbo ? 32 : 24))) { view.quality = cloud ? 0.5 : sharp; // Reading the air costs a quarter of a step, so on large grids it is done less often.
        const renew = dirty === 'now' || (dirty && (!solving || now - renewed >= Math.min(100, Math.max(MOVING, 4 * stepMs)))); view.draw(get().look, renew); if (renew) { dirty = false; renewed = now; } drawn = now; n++; }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }).catch((e: Error) => fail(e.message));
  return () => { live = false; view?.dispose(); view = null; };
}
export const frameObject = (): void => view?.frame();
let shape: Shape | null = null, where: FlowPlace | null = null, sealed: Uint32Array | null = null;
function showFlow(): void { view?.setFlow(field, where ?? undefined); view?.setSealed(sealed); view?.setCustom(null); dirty = 'now'; }
/** The newest complete data of the run on screen, live or saved. */
export const current = (): RunData | null => latest;
export const theView = (): View | null => view;
export const flowOnScreen = (): { field: FlowSource; at: FlowPlace } | null => (field && where ? { field, at: where } : null);
export const shapeOnScreen = (): Shape | null => shape;
function freeFlow(): void { field?.dispose(); rec?.dispose(); solver?.dispose(); field = null; rec = null; solver = null; }
function clearFlow(): void { token++; freeFlow(); where = null; sealed = null; latest = null; const l = get().look; set({ data: get().data + 1, runId: '', look: { ...l, custom: null } }); showFlow(); }

async function adopt(model: ImportedModel, name: string, paths: string[], split = false): Promise<void> {
  source = { model, name, paths };
  const u = await ask<Loaded>({ kind: 'load', model, name, split }), p = { ...defaults(u.understanding), split };
  clearFlow(); if (!get().checking) set({ probes: [] }); for (const k of Object.values(history)) k.length = 0;
  const len = model.notes.map((x) => /of ([\d.]+) s\.$/.exec(x)?.[1]).find(Boolean);
  set({ name: name.replace(/\.[a-z0-9]+$/i, ''), understanding: u.understanding, parts: u.names, notes: model.notes, placement: p, kmh: u.understanding.speed, outcome: null, stale: false, progress: 0, notice: '', splitDone: split, duration: Number(len ?? 0) });
  await rearrange(true); set({ phase: 'ready', busy: '', check: '' });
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
  for (const q of get().probes) out.push(...new SphereGeometry(Math.max(...shape.size) * 0.012, 12, 8).toNonIndexed().translate(...q.at).getAttribute('position').array);
  view?.setMarks(Float32Array.from(out));
}
async function opening(name: string, work: () => Promise<void>, queued = false): Promise<void> {
  if (get().phase === 'opening') return; const before = get().phase, label = get().checking; stop(); if (queued) set({ checking: label });
  set({ phase: 'opening', busy: `Opening ${name}`, error: null });
  try { after = 'ready'; await work(); set({ phase: after, busy: '' }); } catch (e) { set({ phase: before === 'empty' ? 'empty' : 'ready', busy: '' }); if (e instanceof Refused) fail(e.message, e.fix); else fail('This model could not be prepared.', e instanceof Error ? e.message : String(e)); }
}
class Refused extends Error { constructor(m: string, readonly fix: string) { super(m); } }
const take = (r: ImportReply): ImportedModel => { if (!r.ok) throw new Refused(r.message, r.fix); return r.model; };
export const openPaths = async (paths: string[], time = 0): Promise<void> => (/\.aerolab$/i.test(paths[0]!) ? void (await (await import('./exports')).openProject(paths[0]!)) : openFiles(paths, time));
const openFiles = (paths: string[], time: number): Promise<void> => opening(paths[0]!.split('/').pop()!, async () => { const m = take(await window.aero.importPaths(paths, { time })); set({ time }); await adopt(m, paths[0]!.split('/').pop()!, paths); });
export const openSample = (n: SampleName): Promise<void> => opening(n, () => adopt(SAMPLES[n](), n, []));
export const openDialog = async (): Promise<void> => { const p = await window.aero.chooseFiles(); if (p.length) await openPaths(p); };
export const splitParts = (queued = false): Promise<void> => opening(get().name, () => adopt(source!.model, source!.name, source!.paths, true), queued);
export const setTime = (t: number): Promise<void> => (source?.paths.length ? openPaths(source.paths, t) : Promise.resolve());

/** The model on screen, and a way to put any model there. */
export const sourceNow = () => source;
export const adoptModel = (m: ImportedModel, name: string, paths: string[] = []): Promise<void> => opening(name, () => adopt(m, name, paths), true);
let pending = 0;
const addToRun = (q: { at: readonly number[]; name: string }): boolean => !!rec && !!where && rec.addProbe(q.at[0]! / where.cell + where.shift[0], q.at[1]! / where.cell + where.shift[1], q.at[2]! / where.cell + where.shift[2], q.name);
/** Places a probe where the slice was clicked. A run in progress starts recording it at once. */
export function probeAt(clientX: number, clientY: number): boolean {
  const at = view?.pick(clientX, clientY, get().look); if (!at) return false; const n = get().probes, name = `Probe ${n.length + 1}`; if (n.length >= 256) { set({ notice: 'All 256 probes are in use.' }); return false; }
  if (['running', 'paused'].includes(get().phase) && !addToRun({ at, name })) { set({ notice: 'That point is inside the object.' }); return false; } set({ probes: [...n, { at, name }], adding: false }); showWheels(); return true;
}
export function clearProbes(): void { set({ probes: [] }); showWheels(); }
/** Applies any change of pose that is still waiting. */
export async function settle(): Promise<void> { clearTimeout(pending); await rearrange(false); }
/** Changes how the object stands. Needs a new run, so any finished result is marked as old. */
export function place(change: Partial<Placement>): void {
  const p = get().placement; if (!p) return; const s = get();
  if (field) clearFlow(); set({ placement: { ...p, ...change }, stale: s.outcome !== null, phase: s.phase === 'finished' || s.phase === 'failed' ? 'ready' : s.phase });
  clearTimeout(pending); pending = window.setTimeout(() => void rearrange(false).catch((e: Error) => fail('The object could not be turned.', e.message)), 60);
}
export function setSpeed(kmh: number): void { set({ kmh }); judge(); }
export function configure(c: Partial<Pick<ReturnType<typeof get>, 'preset' | 'airflow' | 'turbo' | 'level' | 'wind' | 'air' | 'user'>>): void { set(c); judge(); }
export const look = (l: Partial<Look>): void => { set({ look: { ...get().look, ...l } }); dirty = 'now'; };

export const reynolds = (kmh = get().kmh): number => ((kmh / 3.6) * Math.max(...get().size)) / airFrom(get().air).viscosity;
/** Forces rescale with speed while the surface airflow stays the same kind (SPEC 7). */
function judge(): void {
  const s = get(), o = s.outcome; if (!o) return; const Re = reynolds();
  const sameAir = Re === o.Re || (Re >= 1e4 && o.Re >= 1e4 && (Re >= 3e5) === (o.Re >= 3e5) && wallModelFor(s.airflow, Re) === o.wallModel);
  set({ stale: !field || !sameAir || (!o.precision && gridOf(s.preset) !== o.N) || s.wind !== o.wind });
}
export const tunnelFor = (N: number): Tunnel => { const s = get(); return tunnel(s.size, s.frontal, N, s.placement?.ground ?? 'none', s.placement?.clearance ?? 0); };
export const fits = (N: number): boolean => { const s = get(), t = tunnelFor(N); return t.bytes <= MEMORY_SHARE * (s.info?.totalMemory ?? 8 * 2 ** 30) && t.cells * 14 <= (s.gpu?.maxBinding ?? Infinity) * 64; };
export const gridOf = (p: Preset): number => (p === 'Maximum' ? maximumN(tunnelFor, get().info?.totalMemory ?? 8 * 2 ** 30) : PRESETS[p]);
export const secondsFor = (N: number): number => runSeconds(tunnelFor(N), 0.1, Math.max(50, get().mlups * 0.85)); // drawing and recording take the rest

export function togglePause(): void { const p = get().phase; if (p === 'running') set({ phase: 'paused' }); else if (p === 'paused') { set({ phase: 'running' }); wake?.(); } }
let wake: (() => void) | null = null, partial: (() => void) | null = null;
export function stop(): void { set({ checking: '' }); const p = get().phase; if (p !== 'running' && p !== 'paused' && p !== 'preparing') return; token++; wake?.(); partial?.(); partial = null; window.aero.running(false); window.aero.progress(-1); set({ phase: get().outcome ? 'finished' : 'ready', busy: '' }); }

export async function run(sure = false): Promise<void> {
  const s = get(); if (s.precise || !s.placement || !['ready', 'finished', 'failed'].includes(s.phase)) return; if (s.mode === 'precision' && !s.checking) { await (await import('./precise')).runPrecise(sure); return; }
  let N = gridOf(s.preset); if (!fits(N)) { N = Math.min(N, maximumN(tunnelFor, s.info?.totalMemory ?? 8 * 2 ** 30)); if (N < PRESETS.Preview) { fail('There is not enough memory for even the Preview grid.', 'Close other apps, or test a smaller part of the model.'); return; } }
  if (!sure && !s.checking && s.info && secondsFor(N) > 600 && (await window.aero.info()).onBattery) { set({ askBattery: true }); return; }
  clearTimeout(pending); const me = ++token, id = newId(), air = airFrom(s.air), done = (): void => { window.aero.running(false); window.aero.progress(-1); };
  freeFlow(); where = null; sealed = null; latest = null; showFlow();
  set({ phase: 'preparing', busy: 'Placing the object in the tunnel', askBattery: false, same: null, error: null, notice: '', outcome: null, stale: false, progress: 0, runId: '', verdict: '', data: s.data + 1, look: { ...s.look, custom: null } });
  window.aero.running(true);
  try {
    await rearrange(false);
    const p = get().placement!, size = get().size, wind = p.ground === 'fixed' ? s.wind : 0, plan = planRun(Math.max(...size), s.kmh, N, p.ground, s.airflow, air.viscosity), modelHash = await keepModel(source!.model);
    if (!sure) { // the same model and settings give the same answer, so offer that instead of repeating it
      const key = settingsKey({ modelHash, placement: { ...p, hidden: [...p.hidden], noSeal: [...(p.noSeal ?? [])] }, N, Re: plan.Re, airflow: s.airflow, wind, solver: SOLVER_VERSION }), same = get().runs.find((r) => r.meta.status === 'done' && settingsKey(r.meta) === key);
      if (same && me === token) { done(); set({ phase: 'ready', busy: '', same }); return; }
    }
    const g = await ask<Placed>({ kind: 'voxelize', placement: p, N, U: plan.U, V: s.kmh / 3.6 });
    if (me !== token) return; const device = await getDevice(), area = s.user.area ?? get().frontal, areaCells = area / g.tunnel.cell ** 2;
    if (!(areaCells > 0) || !g.model.boundary.length) { throw new Refused('The object is too thin to appear on this grid.', 'Choose a finer grid.'); }
    where = { cell: g.tunnel.cell, shift: g.shift, dims: g.tunnel.dims, ground: p.ground }; sealed = g.sealed; set({ tunnel: g.tunnel, warnings: g.sealed.length ? [...g.warnings, `${g.sealed.length.toLocaleString('en')} cells of narrow gap were closed, shown in orange. Change Seal gaps under Advanced.`] : g.warnings });
    const about = { kmh: s.kmh, Re: plan.Re, N, airflow: s.airflow, wallModel: plan.wallModel, area, blockage: g.tunnel.blockage, type: p.type, wind };
    for (const a of ATTEMPTS) {
      for (const k of Object.values(history)) k.length = 0;
      freeFlow(); solver = await LbmSolver.create(device, g.model, { ...plan, ...(wind ? { wind: { alpha: wind, zref: Math.max(10 / g.tunnel.cell, size[2] / g.tunnel.cell) } } : {}), ...a.settings }); if (me !== token) { solver.dispose(); solver = null; return; }
      const total = Math.ceil((RUN_LENGTH * N) / plan.U / 2) * 2, log = new HistoryLog(g.model.partCount); rec = new Recorder(solver, Math.ceil((DISCARD * N) / plan.U / 2) * 2, total); const mine = rec; for (const q of s.probes) if (!addToRun(q)) set({ notice: `${q.name} is inside the object or outside the tunnel, so it records nothing.` }); solver.afterPair = (pass, step) => mine.encode(pass, step);
      const meta = describe({ id, name: s.name, preset: s.preset, airflow: s.airflow, kmh: s.kmh, density: air.density, viscosity: air.viscosity, modelHash, level: s.level, attempt: a.tell, wind, check: s.check, user: s.user }, solver, g, p, { size, frontal: get().frontal });
      const flow = new FlowField(solver, rec); field = flow; showFlow(); set({ phase: 'running', busy: '', notice: a.tell, runId: id });
      const ok = await loop(me, solver, flow, mine, log, meta, total, areaCells, about); if (me !== token) return;
      if (ok) {
        set({ busy: 'Saving the results' }); meta.status = 'done'; meta.settled = !!get().outcome?.cd.converged; await publishData(meta, solver, mine, log); if (me !== token) return;
        try { await save(latest!, await thumbnail()); } catch (e) { fail('The results are on screen but could not be saved.', e instanceof Error ? e.message : String(e)); } if (me !== token) return;
        set({ phase: 'finished', progress: 1, busy: '' }); done(); if (!get().checking) window.aero.notify('Run finished', `${get().name}: the results are ready.`); return;
      }
    }
    partial = null; void window.aero.runs.remove(id).then(refresh).catch(() => undefined); set({ phase: 'failed' }); fail('This run became unstable, so it was stopped. The last picture is kept.', 'Try another grid, or a lower speed.');
  } catch (e) {
    if (me !== token) return; set({ phase: 'ready', busy: '' });
    if (e instanceof Refused) fail(e.message, e.fix); else fail('The run could not start.', e instanceof Error ? e.message : String(e));
  }
  done();
}
async function publishData(meta: RunMeta, q: LbmSolver, r: Recorder, log: HistoryLog): Promise<void> { const t = token, d = await collect(meta, q, r, log); if (t !== token) return; latest = d; set({ data: get().data + 1 }); }
/** A small picture for the list of saved runs. */
export async function thumbnail(): Promise<Uint8Array | null> {
  if (!view) return null; view.draw(get().look, false); const c = view.canvas, k = Math.min(1, 480 / c.width), o = new OffscreenCanvas(Math.max(1, Math.round(c.width * k)), Math.max(1, Math.round(c.height * k))); o.getContext('2d')!.drawImage(c, 0, 0, o.width, o.height); return new Uint8Array(await (await o.convertToBlob()).arrayBuffer());
}

async function loop(me: number, q: LbmSolver, f: FlowField, r: Recorder, log: HistoryLog, meta: RunMeta, total: number, area: number, about: Omit<NonNullable<ReturnType<typeof get>['outcome']>, 'cd' | 'cl' | 'cs' | 'now'>): Promise<boolean> {
  const { U } = q.settings, N = q.model.N, health = new HealthCheck(q), files = window.aero.runs, id = meta.id;
  let pairs = 1, checked = 0, shown = 0, cost = 0, kept = performance.now(), fresh = performance.now(), writing = 0, trouble = '', every = 0, next = 0, last = '', ended = kept, bad = false, taking = 0;
  const samples = Math.floor((total - r.from) / 10), plan = await snapshotPlan(meta.level, f.size); if (plan.count) { every = Math.max(1, samples / plan.count); next = every; } if (plan.note) meta.snapshotNote = plan.note;
  q.onForces = (s: ForceSample) => { const [x, y, z] = s.total.force; log.push(s); history.t.push((s.step * U) / N); history.cd.push(coefficient(x, U, area)); history.cs.push(coefficient(y, U, area)); history.cl.push(coefficient(z, U, area)); };
  const publish = (): void => {
    const h = history, i = h.t.length - 1; if (i < 0) return;
    set({ progress: q.steps / total, secondsLeft: (((total - q.steps) / 2) * pace) / 1000, outcome: { ...about, cd: estimate(h.t, h.cd), cl: estimate(h.t, h.cl, 0.01), cs: estimate(h.t, h.cs, 0.01), now: { cd: h.cd[i]!, cl: h.cl[i]!, cs: h.cs[i]! } } });
    window.aero.progress(q.steps / total);
  };
  const write = (name: string, data: Uint8Array): void => { writing++; files.write(id, name, data).catch((e: Error) => { trouble = e.message; }).finally(() => { writing--; }); };
  partial = () => { // stopped by the user: keep what was measured, or nothing if the flow never settled
    void (r.samples ? files.write(id, 'history.bin', historyFile({ history: log.data() })).then(() => files.write(id, 'meta.json', metaFile({ ...meta, steps: q.steps }))) : files.remove(id)).then(refresh).catch(() => undefined);
  };
  // Two short slices are kept queued, so the chip never waits for this code. Together they hold it no longer than one full slice.
  const flight: { done: Promise<void>; n: number; at: number }[] = [], timed: number[] = []; let before = { ms: 0, n: 0 }, pace = 0;
  const land = async (): Promise<void> => {
    const s = flight.shift()!; await s.done; const now = performance.now(), ms = Math.max(0, now - Math.max(s.at, ended)); ended = now; pace = pace ? pace * 0.97 + (0.03 * ms) / s.n : ms / s.n;
    // Two slices may be noticed at once, so they are timed in twos. The middle value leaves out those that shared the chip with a slow frame.
    timed.push((ms + before.ms) / (s.n + before.n)); before = { ms, n: s.n }; if (timed.length > 9) timed.shift(); cost = [...timed].sort((a, b) => a - b)[timed.length >> 1]!; stepMs = cost / 2; dirty ||= true;
  };
  const settleAll = async (): Promise<void> => { while (flight.length) await land(); };
  // Pictures of the flow are read back and written in order while the solver carries on.
  let pictures: Promise<void> = Promise.resolve(), check: Promise<void> = Promise.resolve();
  const picture = (): void => {
    const step = q.steps, e = q.device.createCommandEncoder(); f.updateLive(e); const v = readTexture(q.device, f.live, f.size, e); v.catch(() => undefined); taking++;
    pictures = pictures.then(async () => { const a = await v; if (me === token) write(`snap-${String(++meta.snapshots).padStart(4, '0')}.bin`, pack({ v: a, step: Float64Array.of(step) })); }).catch((x: Error) => { if (me === token) trouble = x.message; }).finally(() => { taking--; });
  };
  const inspect = (): void => { check = check.then(async () => { if (!((await health.maxSpeed()) <= SPEED_LIMIT)) bad = true; }); check.catch(() => undefined); };
  try {
    while (q.steps < total) {
      if (get().phase === 'paused') { await settleAll(); if (me !== token) return false; if (get().phase === 'paused') { await new Promise<void>((ok) => { wake = ok; }); wake = null; } }
      if (me !== token) return false; if (bad) return false;
      const rest = heat < 1, want = (get().turbo ? 50 : sliceMs) * heat, deep = !rest && cost < want * 1.5; // a pair longer than that is queued alone
      if (cost) pairs = Math.max(1, Math.min(64, 2 * pairs, Math.round((deep ? want / 2 : want) / Math.max(cost, 0.02))));
      const n = Math.min(pairs, (total - q.steps) / 2), done = q.slice(n); done.catch(() => undefined); flight.push({ done, n, at: performance.now() });
      if (every && r.samples >= next && meta.snapshots + taking < SNAPSHOTS.most) {
        if (writing > 3) { every *= 2; meta.snapshotNote = 'The disk could not keep up, so fewer pictures of the flow were kept.'; next = r.samples + every; } // never dropped silently
        else { next += every; if (taking > 2) await pictures; if (me !== token) return false; picture(); }
      }
      if (q.steps - checked >= CHECK_EVERY) { checked = q.steps; await check; inspect(); }
      while (flight.length > (deep ? 1 : 0)) { await land(); if (me !== token) return false; }
      if (rest) { await new Promise((ok) => setTimeout(ok, want)); ended = performance.now(); }   // let the chip rest between slices
      const now = performance.now(); if (now - shown > 250) { shown = now; publish(); }
      if (now - kept > 60_000) { await settleAll(); if (me !== token) return false; kept = now; meta.steps = q.steps; write('history.bin', historyFile({ history: log.data() })); write('meta.json', metaFile(meta)); }
      if (r.samples > 8 && now - fresh > 5000 && (get().sheet === 'data' || get().look.custom)) { await settleAll(); if (me !== token) return false; await publishData(meta, q, r, log); if (me !== token) return false; fresh = performance.now(); }
      if (trouble && trouble !== last) { last = trouble; every = 0; set({ notice: `Part of the recording could not be saved: ${trouble}` }); }
    }
    await settleAll(); await check; await pictures; if (me !== token) return false; if (bad) return false;
    partial = null; publish(); return (await health.maxSpeed()) <= SPEED_LIMIT;
  } finally { q.onForces = null; await pictures; health.dispose(); } // nothing late may land in the next attempt
}

/** Puts a saved run back on screen exactly as it was. */
export const openRun = (id: string): Promise<void> => opening(get().runs.find((r) => r.id === id)?.meta.name ?? 'run', async () => {
  const r = await read(id), m = r.meta, model = await readModel(m.modelHash); set({ sheet: '', same: null });
  await adopt(model, m.name, [], !!m.placement.split); const back = m.placement, d = await getDevice(), area = m.user.area ?? m.frontal, a = area / m.cell ** 2;
  set({ placement: { ...back, hidden: new Set(back.hidden), noSeal: new Set(back.noSeal) }, kmh: m.kmh, ...(m.mode === 'live' ? { preset: m.preset as Preset } : { fine: (m.precision?.fine ?? 128) as 128 }), mode: m.mode, airflow: m.airflow, user: m.user, wind: m.wind, name: m.name }); await rearrange(true);
  const { steps, total } = r.history; for (const k of Object.values(history)) k.length = 0; steps.forEach((s, i) => { if (m.mode === 'precision') history.it.push(i + 1); history.t.push((s * m.U) / m.N); history.cd.push(coefficient(total[9 * i]!, m.U, a)); history.cs.push(coefficient(total[9 * i + 1]!, m.U, a)); history.cl.push(coefficient(total[9 * i + 2]!, m.U, a)); });
  field = new StoredFlow(d, r.half, r.solid, m.dims); where = { cell: m.cell, shift: m.shift, dims: m.dims, ground: m.ground }; latest = r; showFlow(); const h = history, i = h.t.length - 1;
  set({ runId: id, data: get().data + 1, progress: 1, warnings: [], outcome: { kmh: m.kmh, Re: m.Re, N: m.N, airflow: m.airflow, wallModel: m.wallModel, area, blockage: m.blockage, type: m.type, wind: m.wind, ...(m.precision ? { precision: { ...m.precision, passed: m.check === 'passed', solver: m.solver } } : {}), cd: estimate(h.t, h.cd), cl: estimate(h.t, h.cl, 0.01), cs: estimate(h.t, h.cs, 0.01), now: { cd: h.cd[i]!, cl: h.cl[i]!, cs: h.cs[i]! } }, look: { ...get().look, average: true } });
  after = 'finished';
});
let after: 'ready' | 'finished' = 'ready';

export function onThermal(state: string): void {
  heat = state === 'serious' ? 0.5 : 1;
  if (state === 'serious') set({ notice: 'Slowed to keep your Mac cool' });
  if (state === 'critical' && get().phase === 'running') { togglePause(); set({ notice: 'Paused because your Mac is too hot. Resume when it has cooled down.' }); }
}
export async function screenshot(canvas: HTMLCanvasElement): Promise<void> {
  if (!view) return; view.draw(get().look, false);
  const b = await new Promise<Blob | null>((r) => canvas.toBlob(r)); if (b) await window.aero.saveFile(`${get().name || 'AeroLab'}.png`, new Uint8Array(await b.arrayBuffer()));
}
