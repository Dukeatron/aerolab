// Gathers a run from the solver and recorder into the one structure everything else reads.
import type { RunData, RunMeta } from '../analysis/run';
import { SOLVER_VERSION } from '../analysis/run';
import type { Arranged, Placed, Placement } from '../geometry/place';
import { rotation } from '../geometry/place';
import type { ForceSample, LbmSolver } from '../solver/lbm';
import type { SurfaceAirflow } from '../solver/types';
import type { Recorder } from './recorder';

/** Parts beyond this many share the last history, so a model with thousands of pieces cannot fill the memory. */
export const HISTORY_PARTS = 64;
export class HistoryLog {
  count = 0; readonly partCount: number; private steps = new Float64Array(1024); private total = new Float32Array(1024 * 9); private parts: Float32Array;
  constructor(readonly modelParts: number) { this.partCount = Math.min(HISTORY_PARTS, modelParts); this.parts = new Float32Array(1024 * 9 * this.partCount); }
  push(s: ForceSample): void {
    if (this.count === this.steps.length) { const g = <T extends Float64Array | Float32Array>(a: T): T => { const b = new (a.constructor as new (n: number) => T)(a.length * 2); b.set(a); return b; }; this.steps = g(this.steps); this.total = g(this.total); this.parts = g(this.parts); }
    const i = this.count++, put = (a: Float32Array, o: number, p: ForceSample['total']) => { for (let k = 0; k < 3; k++) { a[o + k]! += p.force[k]!; a[o + 3 + k]! += p.moment[k]!; a[o + 6 + k]! += p.pressure[k]!; } };
    this.steps[i] = s.step; put(this.total, 9 * i, s.total); for (const p of s.parts) put(this.parts, 9 * (i * this.partCount + Math.min(p.part, this.partCount - 1)), p);
  }
  data(): RunData['history'] { return { steps: this.steps.slice(0, this.count), total: this.total.slice(0, 9 * this.count), parts: this.parts.slice(0, 9 * this.partCount * this.count), partCount: this.partCount }; }
}

export interface About { id: string; name: string; preset: string; airflow: SurfaceAirflow; kmh: number; density: number; viscosity: number; modelHash: string; level: RunMeta['level']; attempt: string; wind: number; check: string; user: RunMeta['user'] }
export const NO_USER: RunMeta['user'] = { mass: 0, power: 0, crr: 0.012, frequency: 0, area: null, length: null };
export function describe(a: About, q: Pick<LbmSolver, 'model' | 'steps'> & { settings: Pick<LbmSolver['settings'], 'Re' | 'U' | 'wallModel'> }, g: Placed, p: Placement, shape: Pick<Arranged, 'size' | 'frontal'>): RunMeta {
  const names = q.model.partNames.length > HISTORY_PARTS ? [...q.model.partNames.slice(0, HISTORY_PARTS - 1), 'All smaller parts'] : q.model.partNames;
  return { id: a.id, name: a.name, created: new Date().toISOString(), status: 'partial', solver: SOLVER_VERSION, mode: 'live', type: p.type, kmh: a.kmh, Re: q.settings.Re, N: q.model.N, U: q.settings.U, preset: a.preset, ground: p.ground, airflow: a.airflow, wallModel: q.settings.wallModel,
    dims: q.model.dims, cell: q.model.cell, shift: g.shift, size: shape.size, frontal: shape.frontal, blockage: g.tunnel.blockage, density: a.density, viscosity: a.viscosity, refPoint: q.model.refPoint, partNames: names,
    wheels: g.wheels.map((w) => ({ ...w, part: Math.min(w.part, HISTORY_PARTS - 1) })), placement: { ...p, hidden: [...p.hidden], noSeal: [...(p.noSeal ?? [])] }, axes: rotation(p), modelHash: a.modelHash, steps: q.steps, settled: false, level: a.level, snapshots: 0, snapshotNote: '', attempt: a.attempt, wind: a.wind, check: a.check, numbers: {}, tapCells: [], probes: [], user: a.user };
}
const solids = new WeakMap<Uint8Array, Uint8Array>();
const solidOf = (f: Uint8Array): Uint8Array => { let s = solids.get(f); if (!s) { s = f.map((v) => (v === 1 ? 1 : 0)); solids.set(f, s); } return s; };
export async function collect(meta: RunMeta, q: LbmSolver, rec: Recorder, log: HistoryLog): Promise<RunData> {
  const history = log.data(), half = await rec.volume('half'), near = await rec.volume('near'), surface = await rec.surface(), taps = await rec.taps(), probes = await rec.probeSeries(), road = await rec.ground();
  return { meta: { ...meta, steps: q.steps, tapCells: Array.from(rec.tapCells), probes: rec.probes.map((p) => ({ ...p })) }, history, half, near, road, surface, taps, probes, solid: solidOf(q.model.flags) };
}
