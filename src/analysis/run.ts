// What a finished run holds, and the scales that turn lattice values into real ones.
import type { Placement, Wheel } from '../geometry/place';
import type { ObjectType } from '../import/understand';
import type { Series, SurfaceStats, VolumeStats } from '../record/recorder';
import type { Ground, SurfaceAirflow } from '../solver/types';
import { dynamicPressure } from './statistics';

export const SOLVER_VERSION = '1.1';
export type Level = 'Everything' | 'Standard' | 'Light';
export interface RunMeta {
  id: string; name: string; created: string; status: 'partial' | 'done'; solver: string; mode: 'live' | 'precision';
  type: ObjectType; kmh: number; Re: number; N: number; U: number; preset: string; ground: Ground; airflow: SurfaceAirflow; wallModel: boolean;
  dims: [number, number, number]; cell: number; shift: [number, number, number]; size: [number, number, number]; frontal: number; blockage: number;
  density: number; viscosity: number; refPoint: [number, number, number]; partNames: string[]; wheels: Wheel[]; placement: Omit<Placement, 'hidden' | 'noSeal'> & { hidden: number[]; noSeal: number[] };
  /** Rotation from the object as set down to the object as tested, row major. */
  axes: number[][]; modelHash: string; steps: number; settled: boolean; level: Level; snapshots: number; snapshotNote: string; attempt: string; /** Wind profile exponent, 0 for even wind. */ wind: number; /** Which reference shape this run checks. */ check: string; /** Every single-number result by catalogue id, as [value, error]. Filled when the run ends. */ numbers: Record<string, [number, number?]>; tapCells: number[]; probes: { cell: number; from: number; name: string }[];
  /** Precision runs only: surface cells along the length, grid size, and what the checks said. */ precision?: { fine: number; cells: number; yPlus: number; drift: number; reasons: string[]; exact: boolean; seconds: number };
  /** Entered by the user; used for top speed, terminal velocity and so on. */
  user: { mass: number; power: number; crr: number; frequency: number; area: number | null; length: number | null };
}
/** Total force, moment and pressure share per pair of steps: nine columns, lattice units. */
export interface History { steps: Float64Array; total: Float32Array; parts: Float32Array; partCount: number }
export interface RunData { meta: RunMeta; history: History; surface: SurfaceStats; half: VolumeStats; near: VolumeStats | null; /** Push of the ground on the air along x, per column of cells. */ road: Float32Array; taps: Series; probes: Series; /** 1 where solid. */ solid: Uint8Array }

/** Fields a steady average cannot give. Precision runs show them as missing instead of as zeros. */
const STEADY_LACKS = new Set(['cprms', 'cpmin', 'cpmax', 'slip', 'prms', 'pskew', 'modelled']), FROM_MODEL = new Set(['urms', 'vrms', 'wrms', 'uu', 'vv', 'ww', 'uv', 'uw', 'vw', 'tke', 'intensity']);
export const recorded = (m: RunMeta, id: string): boolean => m.mode !== 'precision' || !STEADY_LACKS.has(id);
/** In Precision mode all turbulence comes from the turbulence model, so nothing about it is resolved. */
export const classIn = <C extends string>(m: RunMeta | undefined, id: string, cls: C): C | 'Modelled' => (m?.mode === 'precision' && FROM_MODEL.has(id.replace(/^air-/, '')) ? 'Modelled' : cls);

export interface Scales { V: number; q: number; h: number; dt: number; /** Newtons per lattice force. */ F: number; A: number; L: number; /** Seconds per body length of flow. */ S: number }
export function scales(m: RunMeta, kmh = m.kmh): Scales {
  const V = kmh / 3.6, h = m.cell, q = dynamicPressure({ speed: V, area: 1, density: m.density });
  return { V, q, h, dt: (h * m.U) / V, F: (q * h * h) / (0.5 * m.U * m.U), A: m.user.area ?? m.frontal, L: m.user.length ?? Math.max(...m.size), S: (m.N * h) / V };
}
/** Cell index to metres from the object's lowest corner. */
export const metresOf = (m: RunMeta, k: number): [number, number, number] => { const [X, Y] = m.dims; return [(k % X + 0.5 - m.shift[0]) * m.cell, (Math.floor(k / X) % Y + 0.5 - m.shift[1]) * m.cell, (Math.floor(k / X / Y) + 0.5 - m.shift[2]) * m.cell]; };
