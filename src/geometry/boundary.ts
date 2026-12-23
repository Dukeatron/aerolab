import { C, Q } from '../solver/lattice';
import { BSTRIDE, EMPTY, GROUP, THIN } from '../solver/types';

export interface BoundarySource {
  /** Distance in (0,1] from cell (x,y,z) to the surface, travelling against direction i. */
  q(x: number, y: number, z: number, i: number): number;
  normal(x: number, y: number, z: number, out: Float32Array): void;
  part?(x: number, y: number, z: number): number;
  wallVelocity?(x: number, y: number, z: number, part: number, out: Float32Array): void;
}

/** Half-open cell ranges holding every solid cell and at least one cell of air around it. */
export interface Range { min: [number, number, number]; max: [number, number, number] }

/** Whether the solid behind this air cell, followed against the surface normal, ends within THIN cells. */
export function isThin(flags: Uint8Array, dims: readonly [number, number, number], x: number, y: number, z: number, n: ArrayLike<number>): boolean {
  const [NX, NY, NZ] = dims; let run = 0;
  for (let s = 0.5; s < THIN + 3; s += 0.25) {
    const X = Math.floor(x + 0.5 - n[0]! * s), Y = Math.floor(y + 0.5 - n[1]! * s), Z = Math.floor(z + 0.5 - n[2]! * s);
    if (X < 0 || X >= NX || Y < 0 || Y >= NY || Z < 0 || Z >= NZ) return false;
    if (flags[(Z * NY + Y) * NX + X] === 1) run += 0.25; else if (run > 0) return run < THIN;
  }
  return false;
}

/**
 * Finds air cells with a solid neighbour, marks them 2 in `flags`, and returns their records
 * sorted by part and padded to whole groups.
 */
export function buildBoundary(
  flags: Uint8Array, dims: [number, number, number], src: BoundarySource, partCount = 1, range?: Range,
): Uint32Array<ArrayBuffer> {
  const [NX, NY, NZ] = dims;
  const off = C.map((c) => -(c[0] + NX * (c[1] + NY * c[2])));
  const found: number[][] = Array.from({ length: partCount }, () => []);
  const lo = range?.min ?? [0, 0, 0], hi = range?.max ?? dims, xa = Math.max(1, lo[0]), xb = Math.min(NX - 1, hi[0]);
  for (let z = lo[2]; z < hi[2]; z++) for (let y = lo[1]; y < hi[1]; y++) {
    const edge = y === 0 || y === NY - 1 || z === 0 || z === NZ - 1;
    let k = (z * NY + y) * NX + xa;
    for (let x = xa; x < xb; x++, k++) {
      if (flags[k] === 1) continue;
      let mask = 0;
      for (let i = 1; i < Q; i++) {
        if (edge) {
          const Y = y - C[i]![1], Z = z - C[i]![2];
          if (Y < 0 || Y >= NY || Z < 0 || Z >= NZ) continue;
        }
        if (flags[k + off[i]!] === 1) mask |= 1 << i;
      }
      if (!mask) continue;
      flags[k] = 2;
      const part = src.part ? src.part(x, y, z) : 0;
      found[part]!.push(k, mask);
    }
  }
  let total = 0;
  for (const l of found) total += Math.ceil(l.length / 2 / GROUP) * GROUP;
  const u32 = new Uint32Array(total * BSTRIDE), f32 = new Float32Array(u32.buffer);
  const v = new Float32Array(3);
  let at = 0;
  found.forEach((list, part) => {
    if (!list.length) return;
    const n = list.length / 2, padded = Math.ceil(n / GROUP) * GROUP;
    for (let j = 0; j < padded; j++, at++) {
      const o = at * BSTRIDE;
      u32[o + 2] = part;
      if (j >= n) { u32[o] = EMPTY; continue; }
      const k = list[2 * j]!, mask = list[2 * j + 1]!;
      const x = k % NX, y = Math.floor(k / NX) % NY, z = Math.floor(k / (NX * NY));
      u32[o] = k;
      u32[o + 1] = mask;
      src.normal(x, y, z, v);
      f32.set(v, o + 3);
      u32[o + 18] = isThin(flags, dims, x, y, z, v) ? 1 : 0;
      for (let i = 1; i < Q; i++) {
        if (!(mask & (1 << i))) continue;
        const q = Math.min(1, Math.max(1 / 65535, src.q(x, y, z, i)));
        u32[o + 6 + ((i - 1) >> 1)]! |= Math.round(q * 65535) << (((i - 1) & 1) * 16);
      }
      if (src.wallVelocity) { src.wallVelocity(x, y, z, part, v); f32.set(v, o + 15); }
    }
  });
  return u32;
}

/** Surface normals from the solid mask, exactly as the reference solver computes them. */
export function maskNormal(flags: Uint8Array, dims: [number, number, number]) {
  const [NX, NY, NZ] = dims;
  const ball: number[][] = [];
  for (let c = -3; c <= 3; c++) for (let e = -3; e <= 3; e++) for (let f = -3; f <= 3; f++)
    if (f * f + e * e + c * c <= 12) ball.push([f, e, c]);
  return (x: number, y: number, z: number, out: Float32Array): void => {
    let a = 0, b = 0, d = 0;
    for (const [f, e, c] of ball) {
      const X = x + f!, Y = y + e!, Z = z + c!;
      if (X < 0 || X >= NX || Y < 0 || Y >= NY || Z < 0 || Z >= NZ) continue;
      if (flags[(Z * NY + Y) * NX + X] === 1) { a -= f!; b -= e!; d -= c!; }
    }
    const l = Math.sqrt(a * a + b * b + d * d + 1e-9);
    out[0] = a / l; out[1] = b / l; out[2] = d / l;
  };
}

export function frontalCells(flags: Uint8Array, [NX, NY, NZ]: [number, number, number]): number {
  let area = 0;
  for (let k = 0; k < NX * NY * NZ; k += NX) {
    for (let x = 0; x < NX; x++) if (flags[k + x] === 1) { area++; break; }
  }
  return area;
}
