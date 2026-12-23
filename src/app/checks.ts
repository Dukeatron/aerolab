// Runs made one after another: the validation shapes, the grid check, Run both.
import { type CheckId, type CheckResult, CHECKS } from '../analysis/reference';
import type { RunMeta } from '../analysis/run';
import { SOLVER_VERSION } from '../analysis/run';
import type { Placement } from '../geometry/place';
import { type Preset, PRESETS } from '../geometry/tunnel';
import { airFrom } from '../solver/plan';
import { adoptModel, run, settle, sourceNow, stop } from './engine';
import { REFERENCES } from './samples';
import { get, set } from './store';

/** Runs what is on screen, or returns the saved run that already has the same settings. Null when it failed or was stopped. */
export async function runHere(): Promise<RunMeta | null> {
  await settle(); await run(); const s = get(); if (s.same) { const m = s.same.meta; set({ same: null }); return m; }
  return s.phase === 'finished' ? s.runs.find((r) => r.id === s.runId)?.meta ?? null : null;
}
const stopped = (): boolean => !get().checking;

export async function loadChecks(): Promise<void> {
  const out: CheckResult[] = []; for (const f of await window.aero.runs.files('validation')) { const d = await window.aero.runs.read('validation', f.name); if (d) try { const c = JSON.parse(new TextDecoder().decode(d)) as CheckResult; if (c.solver === SOLVER_VERSION) out.push(c); } catch { /* unreadable */ } } set({ checks: out });
}
/** Runs the reference shapes at a preset, then puts the user's own model back. */
export async function validate(preset: Preset, which: CheckId[] = CHECKS.map((c) => c.id)): Promise<void> {
  if (get().checking || ['running', 'paused', 'preparing', 'opening'].includes(get().phase)) return;
  const mine = sourceNow(), before = get(), keep = { placement: before.placement, kmh: before.kmh, preset: before.preset, airflow: before.airflow, level: before.level, wind: before.wind, user: before.user, name: before.name };
  set({ checking: 'Checking accuracy' });
  for (const id of which) {
    if (stopped()) break; const c = CHECKS.find((x) => x.id === id)!; await adoptModel(REFERENCES[id](), c.name);
    const Re = { slow: 100, fast: 1e5, ahmed: 4.29e6 }[id], L = id === 'ahmed' ? 1.044 : 1, kmh = ((Re * airFrom(get().air).viscosity) / L) * 3.6, p = get().placement!;
    set({ check: id, preset, airflow: 'auto', level: 'Light', wind: 0, kmh, user: { ...before.user, area: null, length: null }, placement: { ...p, wheels: [], spinWheels: false, unit: 1, up: 'z', forward: 'x', flipForward: false, ...(id === 'ahmed' ? { type: 'vehicle' as const, ground: 'fixed' as const, clearance: 0.05 } : { type: 'free' as const, ground: 'none' as const }) } });
    set({ checking: `Checking accuracy: ${c.name.toLowerCase()}` }); const m = await runHere(); if (!m) break;
    const r: CheckResult = { id, N: m.N, preset, cd: m.numbers.cd![0], error: m.numbers.cd![1] ?? NaN, cl: m.numbers.cl![0], when: m.created, chip: get().info?.chip ?? '', solver: m.solver };
    await window.aero.runs.write('validation', `${id}-${m.N}.json`, new TextEncoder().encode(JSON.stringify(r))); await loadChecks();
  }
  const shape = stopped(); set({ checking: '', check: '' });
  if (mine) { await adoptModel(mine.model, mine.name, mine.paths); set({ ...keep, placement: keep.placement as Placement }); await settle(); } else { stop(); set({ preset: keep.preset, level: keep.level, airflow: keep.airflow, user: keep.user, wind: keep.wind }); }
  if (!shape) window.aero.notify('Accuracy check finished', 'The results are under Accuracy on This Mac.');
}
const say = (a: RunMeta, b: RunMeta, id: string): string => { const x = a.numbers[id]![0], y = b.numbers[id]![0]; return `${x.toFixed(3)} against ${y.toFixed(3)}`; };
export const nextDown = (N: number): Exclude<Preset, 'Maximum'> | null => (Object.entries(PRESETS) as [Exclude<Preset, 'Maximum'>, number][]).filter(([, n]) => n < N).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
const base = (): RunMeta | null => get().runs.find((r) => r.id === get().runId)?.meta ?? null;
/** Repeats the run on the next grid down and reports how far drag and lift moved. */
export async function gridCheck(): Promise<void> {
  const a = base(), lower = a && nextDown(a.N); if (!a || !lower || get().checking) return; const preset = get().preset; set({ checking: `Grid check at ${lower}`, verdict: '', preset: lower });
  const b = await runHere(); set({ checking: '', preset }); if (!b) return;
  const d = Math.abs(a.numbers.cd![0] / b.numbers.cd![0] - 1) * 100;
  set({ verdict: `Grid check, ${a.preset} against ${b.preset}: Cd ${say(a, b, 'cd')}, so it moved ${d.toFixed(0)}%. Cl ${say(a, b, 'cl')}. ${d < 3 ? 'Drag hardly depends on the grid here.' : 'Drag still depends on the grid, so use a finer one if you can.'}` });
}
/** Runs smooth and turbulent surface air, and reports the range. */
export async function runBoth(): Promise<void> {
  if (get().checking) return; const airflow = get().airflow, out: RunMeta[] = [];
  for (const a of ['smooth', 'turbulent'] as const) { set({ checking: `Run both: ${a} surface air`, verdict: '', airflow: a }); const m = await runHere(); if (!m) break; out.push(m); }
  set({ checking: '', airflow }); if (out.length < 2) return; const [lo, hi] = out.map((m) => m.numbers.drag![0]).sort((x, y) => x - y) as [number, number];
  set({ verdict: `Smooth against turbulent surface air: drag is between ${lo.toPrecision(3)} and ${hi.toPrecision(3)} N. Real surfaces fall somewhere in this range.` });
}
