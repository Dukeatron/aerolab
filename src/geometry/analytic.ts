import { C } from '../solver/lattice';
import type { VoxelModel } from '../solver/types';
import { buildBoundary, frontalCells, maskNormal } from './boundary';

export type Inside = (x: number, y: number, z: number) => boolean;

/** Voxelizes an implicit shape the way the reference solver does, including the bisected wall distance. */
export function fromInside(
  dims: [number, number, number], N: number, inside: Inside, name: string, cell = 1,
  refPoint?: [number, number, number],
  parts?: { names: string[]; of: (x: number, y: number, z: number) => number },
): VoxelModel {
  const [NX, NY, NZ] = dims;
  const flags = new Uint8Array(NX * NY * NZ);
  let k = 0;
  for (let z = 0; z < NZ; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++, k++)
    if (inside(x + 0.5, y + 0.5, z + 0.5)) flags[k] = 1;
  const q = (x: number, y: number, z: number, i: number): number => {
    const c = C[i]!;
    let lo = 0, hi = 1;
    for (let b = 0; b < 12; b++) {
      const m = 0.5 * (lo + hi);
      if (inside(x + 0.5 - m * c[0], y + 0.5 - m * c[1], z + 0.5 - m * c[2])) hi = m; else lo = m;
    }
    return hi;
  };
  const area = frontalCells(flags, dims);
  const boundary = buildBoundary(flags, dims, { q, normal: maskNormal(flags, dims), part: parts?.of }, parts?.names.length ?? 1);
  return {
    dims, N, cell, flags, boundary, partCount: parts?.names.length ?? 1, partNames: parts?.names ?? [name], frontalCells: area,
    refPoint: refPoint ?? [NX / 2, NY / 2, NZ / 2],
  };
}

/** Sphere in the reference tunnel: 12 x 6 x 6 diameters. */
export const sphere = (N: number): VoxelModel =>
  fromInside([12 * N, 6 * N, 6 * N], N, (x, y, z) =>
    (x - 4 * N) ** 2 + (y - 3 * N) ** 2 + (z - 3 * N) ** 2 < 0.25 * N * N, 'Sphere');

/** Ahmed body, 25 degree slant, in the prototype tunnel: 4.5 x 1.6 x 1.0 lengths. */
/** With `regions`, forces are split into front, middle, slant and base. */
export function ahmed(N: number, regions = false): VoxelModel {
  const NX = Math.trunc(4.5 * N), NY = Math.trunc(1.6 * N), NZ = N;
  const h = 1.044 / N, r = 0.1, H = 0.288, B = 0.389, L = 1.044, a = (25 * Math.PI) / 180;
  const inside: Inside = (px, py, pz) => {
    const X = px * h - 1.044, Y = Math.abs((py - NY / 2) * h), Z = pz * h - 0.05;
    if (X < 0 || X > L || Y > B / 2 || Z < 0 || Z > H) return false;
    if (X < r) {
      const d = r - X, e = Math.max(0, Y - (B / 2 - r)), g = Math.max(0, Math.abs(Z - H / 2) - (H / 2 - r));
      if (d * d + e * e > r * r || d * d + g * g > r * r) return false;
    }
    const xs = L - 0.222 * Math.cos(a);
    return !(X > xs && Z > H - (X - xs) * Math.tan(a));
  };
  const region = (x: number, _y: number, z: number): number => {
    const X = (x + 0.5) * h - L, Z = (z + 0.5) * h - 0.05, xs = L - 0.222 * Math.cos(a);
    if (X < r) return 0;
    if (X > L) return 3;
    return X > xs && Z > H - (X - xs) * Math.tan(a) - 0.5 * h ? 2 : 1;
  };
  return fromInside([NX, NY, NZ], N, inside, 'Ahmed body', h, undefined,
    regions ? { names: ['Front', 'Middle', 'Slant', 'Base'], of: region } : undefined);
}

/** Plain box with the Ahmed body's length, width, height and ground clearance, in the same tunnel. */
export function ahmedBox(N: number): VoxelModel {
  const NX = Math.trunc(4.5 * N), NY = Math.trunc(1.6 * N), h = 1.044 / N;
  return fromInside([NX, NY, N], N, (px, py, pz) => {
    const X = px * h - 1.044, Y = Math.abs((py - NY / 2) * h), Z = pz * h - 0.05;
    return X >= 0 && X <= 1.044 && Y <= 0.389 / 2 && Z >= 0 && Z <= 0.288;
  }, 'Box', h);
}
