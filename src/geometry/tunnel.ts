// Tunnel size and grid choice (SPEC 4.4 and 4.5).
import type { Ground } from '../solver/types';

export const PRESETS = { Preview: 64, Standard: 96, Fine: 160, Ultra: 224 } as const;
export type Preset = keyof typeof PRESETS | 'Maximum';
export const BYTES_PER_CELL = 92;
export const MEMORY_SHARE = 0.65;
export const MAX_BLOCKAGE = 0.05;

export interface Tunnel {
  dims: [number, number, number];
  /** Where the object's bounding-box minimum sits, in cells. */
  origin: [number, number, number];
  N: number; cell: number; cells: number; bytes: number;
  /** Frontal area over tunnel cross-section. */
  blockage: number;
}

/** `box` is the object's size in metres (x along the flow); `frontal` its projected area in square metres. */
export function tunnel(box: [number, number, number], frontal: number, N: number, ground: Ground, clearance = 0): Tunnel {
  const S = Math.max(...box), h = S / N, onGround = ground !== 'none';
  let w = box[1] + 1.6 * S, t = box[2] + (onGround ? 0.9 * S + clearance : 1.6 * S);
  const grow = Math.sqrt(Math.max(1, frontal / (MAX_BLOCKAGE * w * t))); w *= grow; t *= grow;
  const up = (v: number, m: number): number => Math.ceil(v / h / m - 1e-6) * m;
  const dims: [number, number, number] = [up(box[0] + 3.5 * S, 4), up(w, 2), up(t, 2)];
  const cells = dims[0] * dims[1] * dims[2];
  return { dims, N, cell: h, cells, bytes: cells * BYTES_PER_CELL, blockage: frontal / (dims[1] * dims[2] * h * h),
    origin: [N, (dims[1] - box[1] / h) / 2, onGround ? clearance / h : (dims[2] - box[2] / h) / 2] };
}

/** The largest grid that fits in the allowed share of this Mac's memory. */
export function maximumN(make: (N: number) => Tunnel, totalMemory: number): number {
  let lo = 0, hi = 1024;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (make(m).bytes <= totalMemory * MEMORY_SHARE) lo = m; else hi = m; }
  return lo;
}
/** Steps for 12 S of airflow at lattice speed U. */
export const runSteps = (N: number, U: number): number => 2 * Math.ceil((6 * N) / U);
export const runSeconds = (t: Tunnel, U: number, mlups: number): number => (t.cells * runSteps(t.N, U)) / (mlups * 1e6);
