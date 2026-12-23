// Precision mode in the page: prepares the shape, starts OpenFOAM through the main process, and saves the answer as an ordinary run.
import type { Grid } from '../../precision/result';
import { toRun, wheelsInMetres } from '../../precision/result';
import type { Outcome as PrecisionOutcome, Progress as PrecisionProgress } from '../../electron/precision';
import { PRESETS } from '../geometry/tunnel';
import type { VoxelModel } from '../solver/types';
import { airFrom, planRun } from '../solver/plan';
import { describe } from '../record/collect';
import { adoptModel, openRun, settle, sourceNow, thumbnail, tunnelFor } from './engine';
import type { Precise as Prepared } from './geometry.worker';
import { keepModel, newId, refresh, save, saveMeta } from './library';
import { REFERENCES } from './samples';
import { get, set, type Fine } from './store';
import { ask } from './worker';

/** Raise when the mesh or solver settings change: earlier gate results then no longer count. */
export const RECIPE = 1;
export const FINE: Record<Fine, { name: string; iterations: number; time: string }> = { 64: { name: 'Coarse', iterations: 800, time: 'under a minute' }, 128: { name: 'Normal', iterations: 1000, time: 'about 3 minutes' }, 256: { name: 'Fine', iterations: 1500, time: 'much longer, likely over half an hour,' } };
export const PUBLISHED = 0.2875, GATE = 0.08;
export interface GateResult { fine: Fine; cd: number; cl: number; passed: boolean; reasons: string[]; cells: number; when: string; chip: string; version: string; recipe: number }
/** Cells along the object the results are read back on: as in Live at Standard, or fewer where the tunnel is very large. */
const readBack = (): number => { const N = PRESETS.Standard, c = tunnelFor(N).cells / 8; return c <= MOST_POINTS ? N : Math.floor(N * Math.cbrt(MOST_POINTS / c) * 0.98); }, MOST_POINTS = 3e6;
export const gateFor = (fine: Fine): GateResult | undefined => { const s = get(); return s.gates.find((g) => g.fine === fine && g.recipe === RECIPE && g.version === s.foam?.version && g.chip === s.info?.chip); };

export async function findFoam(): Promise<void> {
  const gates: GateResult[] = []; for (const f of await window.aero.runs.files('precision').catch(() => [])) { const d = await window.aero.runs.read('precision', f.name); if (d) try { gates.push(JSON.parse(new TextDecoder().decode(d)) as GateResult); } catch { /* unreadable */ } }
  set({ gates, foam: await window.aero.precision.find() });
}
window.aero?.precision.onProgress((p: PrecisionProgress) => { const w = get().precise; if (!w) return; for (const r of p.rows) { w.t.push(r[0]!); w.cd.push(r[1]! / w.qA); w.cl.push(r[3]! / w.qA); } for (const r of p.residuals) w.residuals.push(r); set({ precise: { ...w, step: p.step, of: p.of, say: p.say, cells: p.cells || w.cells, iteration: p.iteration, slice: p.slice ?? w.slice } }); window.aero.progress(p.iterations ? p.iteration / p.iterations : 0); });
export const stopPrecise = (): void => window.aero.precision.stop();

/** Runs what is on screen. The Live result stays until this one is ready, and stays for good if this one fails. Returns the saved run's id. */
export async function runPrecise(sure = false, gate = false): Promise<string | null> {
  const s = get(), fine = s.fine; if (s.precise || !s.placement || !['ready', 'finished', 'failed'].includes(s.phase)) return null; if (!s.foam?.version) { set({ error: { message: 'Precision mode needs OpenFOAM, which is not on this Mac.', fix: 'The Setup panel shows how to install it.' } }); return null; }
  if (!sure && fine === 256 && (await window.aero.info()).onBattery) { set({ askBattery: true }); return null; }
  const src = sourceNow()!, V = s.kmh / 3.6, air = airFrom(s.air), t0 = performance.now(); set({ askBattery: false, error: null, notice: '', precise: { step: 0, of: 7, say: 'Closing the surface', cells: 0, iteration: 0, iterations: FINE[fine].iterations, t: [], cd: [], cl: [], residuals: [], slice: null, qA: 1, exact: true } }); window.aero.running(true);
  try {
    await settle(); const READ = readBack(), p = get().placement!, size = get().size, frontal = get().frontal, area = s.user.area ?? frontal, plan = planRun(Math.max(...size), s.kmh, READ, p.ground, s.airflow, air.viscosity), modelHash = await keepModel(src.model), g = await ask<Prepared>({ kind: 'precise', placement: p, N: READ, U: plan.U, V }), m = g.placed.model, cell = m.cell, shift = g.placed.shift;
    set({ precise: { ...get().precise!, qA: 0.5 * air.density * V * V * area, exact: g.exact } }); const points = m.dims.map((d) => Math.floor(d / 2)) as [number, number, number], wheels = g.exact && p.type === 'vehicle' && p.spinWheels && p.ground === 'moving' ? g.placed.wheels.filter((w) => w.part >= 0 && w.part < g.parts.length) : [];
    const out: PrecisionOutcome = await window.aero.precision.start({ parts: g.parts, size, clearance: p.clearance ?? 0, ground: p.ground, V, nu: air.viscosity, rho: air.density, area, wheels: wheelsInMetres(wheels, shift, cell), fine, iterations: FINE[fine].iterations, about: [0, 1, 2].map((a) => (m.refPoint[a]! - shift[a]!) * cell) as [number, number, number], grid: { origin: shift.map((v) => (-1 - v) * cell) as [number, number, number], points, step: 2 * cell } }, gate || !!gateFor(fine)?.passed);
    if (!out.ok) { if (!out.stopped) set({ error: { message: out.step ? `Precision mode stopped at this step: ${out.step.toLowerCase()}.` : out.message, fix: `${out.step ? `${out.message}. ` : ''}${get().outcome ? 'Your Live result is still here. ' : ''}${out.step ? 'Live mode works on shapes this mode cannot mesh.' : ''}`.trim() } }); return null; }
    const model: VoxelModel = g.exact ? m : { ...m, partNames: ['Whole object'], partCount: 1 }, cells: number[] = [], part: number[] = []; g.placed.touching.forEach((c, i) => { cells.push(c); part.push(g.exact ? g.placed.touchingPart[i]! : 0); });
    const id = newId(), meta = describe({ id, name: s.name, preset: `Precision ${FINE[fine].name.toLowerCase()}`, airflow: 'turbulent', kmh: s.kmh, density: air.density, viscosity: air.viscosity, modelHash, level: 'Everything', attempt: '', wind: 0, check: '', user: s.user }, { model, settings: { ...plan, wallModel: true }, steps: 0 }, { ...g.placed, wheels }, p, { size, frontal });
    const v = out.verdict; Object.assign(meta, { mode: 'precision', solver: `OpenFOAM ${out.version}`, status: 'done', settled: v.drift <= 0.01, check: v.ok ? 'passed' : '', precision: { fine, cells: out.cells, yPlus: v.yPlus, drift: v.drift, reasons: v.reasons, exact: g.exact, seconds: Math.round((performance.now() - t0) / 1000) } });
    const grid: Grid = { flags: m.flags, cells: Uint32Array.from(cells), part: Uint16Array.from(part) }, r = toRun(meta, out.raw, grid);
    if (gate) { const cd = r.meta.precision!, off = v.cd / PUBLISHED - 1, passed = v.ok && Math.abs(off) <= GATE; if (v.ok && !passed) cd.reasons.push(`The reference car reads ${(off * 100).toFixed(0)}% off, more than 8%`); if (!passed) r.meta.check = ''; }
    await save(r, null); await refresh(); window.aero.notify('Precision run finished', `${s.name}: the results are ready.`);
    if (gate) { const cl = r.meta.numbers.cl![0], res: GateResult = { fine, cd: v.cd, cl, passed: r.meta.check === 'passed', reasons: r.meta.precision!.reasons, cells: out.cells, when: r.meta.created, chip: s.info?.chip ?? '', version: out.version, recipe: RECIPE }; await window.aero.runs.write('precision', `gate-${fine}.json`, new TextEncoder().encode(JSON.stringify(res))); await findFoam(); }
    if (sourceNow() === src) { set({ precise: null }); await openRun(id); const pic = await thumbnail(); if (pic) { await window.aero.runs.write(id, 'thumb.png', pic); await saveMeta(r.meta); await refresh(); } } else set({ notice: `The Precision run of ${s.name} is under Saved runs.` });
    return id;
  } catch (e) { set({ error: { message: 'The Precision run could not be finished.', fix: e instanceof Error ? e.message : String(e) } }); return null; }
  finally { set({ precise: null }); window.aero.running(false); window.aero.progress(-1); }
}
/** Runs the reference car with the chosen mesh, stores whether it passed, and puts the user's model back. */
export async function runGate(): Promise<void> {
  const mine = sourceNow(), b = get(); if (b.precise || b.checking || ['running', 'paused', 'preparing', 'opening'].includes(b.phase)) return;
  await adoptModel(REFERENCES.ahmed(), 'Reference car'); const p = get().placement!; set({ airflow: 'auto', wind: 0, kmh: ((4.29e6 * airFrom(get().air).viscosity) / 1.044) * 3.6, user: { ...b.user, area: null, length: null }, placement: { ...p, wheels: [], spinWheels: false, unit: 1, up: 'z', forward: 'x', flipForward: false, type: 'vehicle', ground: 'fixed', clearance: 0.05 } });
  await runPrecise(true, true); const g = gateFor(b.fine), fail = get().error; if (mine) { await adoptModel(mine.model, mine.name, mine.paths); set({ placement: b.placement, kmh: b.kmh, airflow: b.airflow, wind: b.wind, user: b.user, name: b.name, mode: 'precision', error: fail }); await settle(); } if (g) set({ notice: `The reference car reads Cd ${g.cd.toFixed(3)} against ${PUBLISHED} published. ${g.passed ? 'This Mac passes at this grid.' : 'That does not pass, so results stay marked as not checked.'}` });
}
