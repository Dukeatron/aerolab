// Sweeps: many runs, one after another, written to disk after each so a restart loses at most the run in progress.
import type { RunMeta } from '../analysis/run';
import { grid, type Row, type Sweep, type Variable } from '../analysis/sweep';
import type { Placement } from '../geometry/place';
import type { Preset } from '../geometry/tunnel';
import type { SurfaceAirflow } from '../solver/types';
import { runHere } from './checks';
import { adoptModel, settle, sourceNow } from './engine';
import { keepModel, newId, readModel } from './library';
import { get, set } from './store';

const AIRS: SurfaceAirflow[] = ['smooth', 'turbulent'];
interface Base { placement: Omit<Placement, 'hidden' | 'noSeal'> & { hidden: number[]; noSeal: number[] }; kmh: number; preset: Preset; airflow: SurfaceAirflow; wind: number; name: string; split: boolean; user: RunMeta['user'] }
const store = (s: Sweep): Promise<void> => window.aero.runs.write('sweeps', `${s.id}.json`, new TextEncoder().encode(JSON.stringify(s)));
export async function loadSweeps(): Promise<void> { const out: Sweep[] = []; for (const f of await window.aero.runs.files('sweeps')) { const d = await window.aero.runs.read('sweeps', f.name); if (d) try { out.push(JSON.parse(new TextDecoder().decode(d)) as Sweep); } catch { /* unreadable */ } } set({ sweeps: out.sort((a, b) => b.created.localeCompare(a.created)) }); }
export async function newSweep(a: Sweep['a'], b: Sweep['b'], models?: { hash: string }[]): Promise<Sweep | null> {
  const s = get(), src = sourceNow(), p = s.placement; if (!src || !p) return null; const base: Base = { placement: { ...p, hidden: [...p.hidden], noSeal: [...(p.noSeal ?? [])] }, kmh: s.kmh, preset: s.preset, airflow: s.airflow, wind: s.wind, name: s.name, split: s.splitDone, user: s.user };
  const w: Sweep = { id: `sweep-${newId()}`, name: s.name, created: new Date().toISOString(), modelHash: await keepModel(src.model), a, b, points: grid(a.values, b?.values ?? null), base: { ...base, models }, done: false }; await store(w); await loadSweeps(); return w;
}
/** Reads each file, stores it, and sweeps over them with their own defaults and the current speed and grid. */
export async function newFileSweep(paths: string[]): Promise<Sweep | null> {
  const models: { hash: string }[] = [], labels: string[] = []; for (const p of paths) { const r = await window.aero.importPaths([p], {}); if (!r.ok) { set({ notice: `${p.split('/').pop()} was left out: ${r.message}` }); continue; } models.push({ hash: await keepModel(r.model) }); labels.push(p.split('/').pop()!); }
  if (models.length < 2) return null; if (!sourceNow()) await adoptModel(await readModel(models[0]!.hash), labels[0]!); return newSweep({ variable: 'file', values: models.map((_, i) => i), labels }, null, models);
}
async function apply(v: Sweep['a'], x: number, w: Sweep): Promise<void> {
  const s = get(), p = s.placement!, to = (c: Partial<Placement>): void => set({ placement: { ...p, ...c } }), b = w.base as Base & { models?: { hash: string }[] };
  const act: Record<Variable, () => void | Promise<void>> = { speed: () => set({ kmh: x }), yaw: () => to({ yaw: x }), pitch: () => to({ pitch: x }), roll: () => to({ roll: x }), clearance: () => to({ clearance: x / 1000 }), part: () => to({ tilt: { part: v.part ?? 0, degrees: x } }), air: () => set({ airflow: AIRS[x] ?? 'auto' }), grid: () => set({ preset: (['Preview', 'Standard', 'Fine', 'Ultra'] as const)[x]! }),
    file: async () => { await adoptModel(await readModel(b.models![x]!.hash), v.labels![x]!); set({ kmh: b.kmh }); } }; await act[v.variable]();
}
/** Runs every point that has no result yet. Safe to call again after a stop, a crash or a restart. */
export async function continueSweep(w: Sweep): Promise<void> {
  if (get().checking || ['running', 'paused', 'preparing', 'opening'].includes(get().phase)) return; const b = w.base as Base, label = (i: number): string => `Sweep: ${i + 1} of ${w.points.length}`; set({ checking: label(0), sheet: '' }); let onScreen = '';
  for (const [i, q] of w.points.entries()) {
    if (!get().checking) return; if (q.run && get().runs.some((r) => r.id === q.run && r.meta.status === 'done')) continue; set({ checking: label(i) });
    try {
      if (onScreen !== w.modelHash) { await adoptModel(await readModel(w.modelHash), w.name); if (b.split) await (await import('./engine')).splitParts(true); onScreen = w.modelHash; }
      set({ kmh: b.kmh, preset: b.preset, airflow: b.airflow, wind: b.wind, user: b.user, name: w.name, level: 'Light', placement: { ...b.placement, hidden: new Set(b.placement.hidden), noSeal: new Set(b.placement.noSeal) } });
      if (w.a.variable === 'file') onScreen = ''; await apply(w.a, q.x, w); if (w.b && q.y !== undefined) await apply(w.b, q.y, w); await settle();
      const m = await runHere(); if (!get().checking) return; if (m) { q.run = m.id; delete q.failed; } else { q.failed = true; q.run = null; }
    } catch (e) { q.failed = true; set({ notice: `One point failed: ${e instanceof Error ? e.message : String(e)}` }); } await store(w); await loadSweeps();
  }
  w.done = w.points.every((q) => q.run); await store(w); set({ checking: '', level: 'Everything', error: null }); await loadSweeps(); window.aero.notify('Sweep finished', `${w.name}: ${w.points.filter((q) => q.run).length} of ${w.points.length} runs are ready.`);
}
export async function removeSweep(id: string): Promise<void> { await window.aero.runs.remove('sweeps', `${id}.json`); await loadSweeps(); }
export const rowsOf = (w: Sweep, y?: number): Row[] => w.points.filter((q) => q.y === y).flatMap((q) => { const m = get().runs.find((r) => r.id === q.run)?.meta; return m ? [{ x: q.x, n: m.numbers, settled: m.settled }] : []; });
