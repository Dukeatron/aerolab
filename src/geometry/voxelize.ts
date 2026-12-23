// Turns any triangle soup into solid cells (SPEC 4.3) without ever asking which side of a triangle is "inside".
import { BufferAttribute, BufferGeometry, DoubleSide, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { C } from '../solver/lattice';
import type { VoxelModel } from '../solver/types';
import { buildBoundary, frontalCells, maskNormal, type Range } from './boundary';

export interface VoxelInput {
  /** Triangle corners in cells, already placed in the tunnel. */
  positions: Float32Array;
  index: Uint32Array;
  /** Part of each triangle. */
  triPart: Uint16Array | Uint32Array;
  partNames: string[];
  dims: [number, number, number];
  N: number; cell: number;
  /** Close gaps up to about twice this many cells. */
  seal?: number;
  noSeal?: ReadonlySet<number>;
  refPoint?: [number, number, number];
  wallVelocity?: (x: number, y: number, z: number, part: number, out: Float32Array) => void;
}
export interface VoxelResult { model: VoxelModel; sealed: Uint32Array; solidCells: number }

const MARK = 8;          // the surface passes through this cell
const EPS = 1e-6;

/**
 * For every line through cell centres that crosses the triangle, marks the nearest cell and records which pair of
 * neighbouring centres the surface separates (bits 0 to 2: the +x, +y, +z neighbour). No 6-connected path can pass.
 */
function rasterize(v: Float32Array, idx: Uint32Array, dims: [number, number, number], skip: (t: number) => boolean, surf: Uint8Array): void {
  const stride = [1, dims[0], dims[0] * dims[1]];
  for (let t = 0; t < idx.length / 3; t++) {
    if (skip(t)) continue;
    const i = idx[3 * t]! * 3, j = idx[3 * t + 1]! * 3, k = idx[3 * t + 2]! * 3;
    for (let a = 0; a < 3; a++) {
      const b = (a + 1) % 3, c = (a + 2) % 3;
      const x0 = v[i + b]!, y0 = v[i + c]!, x1 = v[j + b]!, y1 = v[j + c]!, x2 = v[k + b]!, y2 = v[k + c]!;
      const det = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
      if (Math.abs(det) < 1e-12) continue;                       // edge-on: the other axes catch it
      const lo = Math.max(0, Math.ceil(Math.min(x0, x1, x2) - 0.5 - EPS)), hi = Math.min(dims[b]! - 1, Math.floor(Math.max(x0, x1, x2) - 0.5 + EPS));
      const lo2 = Math.max(0, Math.ceil(Math.min(y0, y1, y2) - 0.5 - EPS)), hi2 = Math.min(dims[c]! - 1, Math.floor(Math.max(y0, y1, y2) - 0.5 + EPS));
      const z0 = v[i + a]!, z1 = v[j + a]!, z2 = v[k + a]!, tol = EPS * (1 + 1 / Math.sqrt(Math.abs(det)));
      for (let q = lo2; q <= hi2; q++) for (let p = lo; p <= hi; p++) {
        const X = p + 0.5 - x0, Y = q + 0.5 - y0;
        const s = (X * (y2 - y0) - (x2 - x0) * Y) / det, r = ((x1 - x0) * Y - X * (y1 - y0)) / det;
        if (s < -tol || r < -tol || s + r > 1 + tol) continue;
        const h = z0 + s * (z1 - z0) + r * (z2 - z0) - 0.5, left = Math.floor(h), at = p * stride[b]! + q * stride[c]!;
        const near = Math.round(h);
        if (near >= 0 && near < dims[a]!) surf[at + near * stride[a]!]! |= MARK;
        if (left >= 0 && left < dims[a]! - 1) surf[at + left * stride[a]!]! |= 1 << a;
      }
    }
  }
}

/** Spreads `from` through cells accepted by `open`, 6-connected. At most `steps` layers. Cells reached get `value`. */
function spread(state: Uint8Array, front: number[] | Uint32Array, value: number, dims: [number, number, number], open: (k: number) => boolean, steps = Infinity): void {
  const [NX, NY, NZ] = dims, P = NX * NY;
  let cur: ArrayLike<number> = front;
  for (let s = 0; s < steps && cur.length; s++) {
    const next: number[] = [];
    for (let n = 0; n < cur.length; n++) {
      const k = cur[n]!, x = k % NX, y = Math.floor(k / NX) % NY, z = Math.floor(k / P);
      const go = (m: number): void => { if (state[m] !== value && open(m)) { state[m] = value; next.push(m); } };
      if (x > 0) go(k - 1); if (x < NX - 1) go(k + 1);
      if (y > 0) go(k - NX); if (y < NY - 1) go(k + NX);
      if (z > 0) go(k - P); if (z < NZ - 1) go(k + P);
    }
    cur = next;
  }
}

export function voxelize(o: VoxelInput): VoxelResult {
  const { positions, index, triPart, dims } = o, seal = Math.max(0, Math.min(5, Math.round(o.seal ?? 1))), pad = seal + 2;
  // Work in a box around the object: everything outside it is open air, and a tunnel is mostly air.
  const lo: [number, number, number] = [...dims], hi: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < index.length; i++) for (let a = 0; a < 3; a++) {
    const c = positions[index[i]! * 3 + a]!; if (c < lo[a]!) lo[a] = c; if (c > hi[a]!) hi[a] = c;
  }
  for (let a = 0; a < 3; a++) { lo[a] = Math.max(0, Math.floor(Math.min(lo[a]!, dims[a]!)) - pad); hi[a] = Math.max(lo[a]! + 1, Math.min(dims[a]!, Math.ceil(Math.max(hi[a]!, 0)) + pad)); }
  const L = lo.map((v, a) => hi[a]! - v) as [number, number, number], local = solidCells(positions, index, triPart, L, lo, seal, o.noSeal);
  const flags = new Uint8Array(dims[0] * dims[1] * dims[2]); let count = 0;
  const global = (k: number): number => (((Math.floor(k / (L[0] * L[1])) + lo[2]) * dims[1]) + (Math.floor(k / L[0]) % L[1]) + lo[1]) * dims[0] + (k % L[0]) + lo[0];
  for (let k = 0; k < local.solid.length; k++) if (local.solid[k]) { flags[global(k)] = 1; count++; }
  const pockets = fillPockets(flags, dims, { min: lo, max: hi }), sealed = Uint32Array.from([...local.sealed.map(global), ...pockets]); count += pockets.length;
  return { sealed, solidCells: count, model: finish(o, flags, { min: lo, max: hi }) };
}

/**
 * Makes dead-end pockets one cell wide solid: air cells with at least five of six faces closed, the ground included.
 * No air can pass through them on this grid, and moving walls (a tyre meeting the road) would pump one empty until the run fails.
 */
function fillPockets(flags: Uint8Array, dims: [number, number, number], r: Range): number[] {
  const [NX, NY, NZ] = dims, P = NX * NY, filled: number[] = [], todo: number[] = [];
  const look = (k: number): void => {
    if (flags[k]) return; const x = k % NX, y = Math.floor(k / NX) % NY, z = Math.floor(k / P); let shut = 0;
    if (x > 0 && flags[k - 1]) shut++; if (x < NX - 1 && flags[k + 1]) shut++;
    if (y > 0 && flags[k - NX]) shut++; if (y < NY - 1 && flags[k + NX]) shut++;
    if (z === 0 || flags[k - P]) shut++; if (z < NZ - 1 && flags[k + P]) shut++;
    if (shut >= 5) { flags[k] = 1; filled.push(k); todo.push(k); }
  };
  for (let z = r.min[2]; z < r.max[2]; z++) for (let y = r.min[1]; y < r.max[1]; y++) for (let x = r.min[0]; x < r.max[0]; x++) look((z * NY + y) * NX + x);
  for (let k = todo.pop(); k !== undefined; k = todo.pop()) for (const m of [k - 1, k + 1, k - NX, k + NX, k - P, k + P]) if (m >= 0 && m < flags.length) look(m);
  return filled;
}

function solidCells(positions: Float32Array, index: Uint32Array, triPart: ArrayLike<number>, dims: [number, number, number], lo: [number, number, number], seal: number, noSeal?: ReadonlySet<number>): { solid: Uint8Array; sealed: number[] } {
  const [NX, NY, NZ] = dims, n = NX * NY * NZ, P = NX * NY, surf = new Uint8Array(n), v = new Float32Array(positions.length), OUT = 1;
  for (let i = 0; i < v.length; i++) v[i] = positions[i]! - lo[i % 3]!;
  rasterize(v, index, dims, () => false, surf);
  const marked = (k: number): boolean => (surf[k]! & MARK) !== 0, rim0: number[] = [];
  // Air enters through every face of the box except the ground.
  for (let z = 0; z < NZ; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) {
    const face = x === 0 || x === NX - 1 || y === 0 || y === NY - 1 || z === NZ - 1 || (z === 0 && lo[2] > 0);
    if (face) rim0.push((z * NY + y) * NX + x); else if (x === 1) x = NX - 2;
  }
  const flood = (blocked: (k: number) => boolean): Uint8Array => {
    const s = new Uint8Array(n), f = rim0.filter((k) => !blocked(k)); for (const k of f) s[k] = OUT;
    spread(s, f, OUT, dims, (k) => !blocked(k)); return s;
  };
  let out = flood(marked); const sealed: number[] = [];
  if (seal) {
    // Closing: thicken the surface, fill the outside, then let the outside grow back by the same amount.
    let base = surf;
    if (noSeal?.size) { base = new Uint8Array(n); rasterize(v, index, dims, (t) => noSeal.has(triPart[t]!), base); }
    const thick = new Uint8Array(n), start: number[] = [];
    for (let k = 0; k < n; k++) if (base[k]! & MARK) { thick[k] = 1; start.push(k); }
    spread(thick, start, 1, dims, () => true, seal);
    const s = flood((k) => thick[k] === 1 || marked(k)), rim: number[] = [];
    for (let k = 0; k < n; k++) if (s[k] === OUT && (thick[k + 1] || thick[k - 1] || thick[k + NX] || thick[k - NX] || thick[k + P] || thick[k - P])) rim.push(k);
    spread(s, rim, OUT, dims, (k) => !marked(k), seal);
    for (let k = 0; k < n; k++) if (out[k] === OUT && s[k] !== OUT) sealed.push(k);
    out = s;
  }
  // Surface cells whose centre is outside go back to being air, unless that would open a thin sheet.
  const step = [1, NX, P];
  for (let k = 0; k < n; k++) {
    if (!marked(k)) continue;
    const c = [k % NX, Math.floor(k / NX) % NY, Math.floor(k / P)];
    let free = false, across = false;
    for (let a = 0; a < 3; a++) {
      if (c[a]! > 0 && out[k - step[a]!] === OUT) { if (surf[k - step[a]!]! & (1 << a)) across = true; else free = true; }
      if (c[a]! < dims[a]! - 1 && out[k + step[a]!] === OUT) { if (surf[k]! & (1 << a)) across = true; else free = true; }
    }
    if (free && !across) out[k] = OUT;
  }
  const solid = new Uint8Array(n); for (let k = 0; k < n; k++) if (out[k] !== OUT) solid[k] = 1;
  return { solid, sealed };
}

function finish(o: VoxelInput, flags: Uint8Array, range: Range): VoxelModel {
  const { positions: v, index, triPart, dims } = o, [NX, NY, NZ] = dims;
  const area = frontalCells(flags, dims), names = o.partNames.length ? o.partNames : ['Model'];
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(v, 3)); g.setIndex(new BufferAttribute(index, 1));
  const bvh = index.length ? new MeshBVH(g, { indirect: true }) : null, ray = new Ray(), dir = new Vector3(), at = new Vector3();
  const cast = (x: number, y: number, z: number, i: number): { d: number; tri: number } | null => {
    const e = C[i]!, len = Math.hypot(e[0], e[1], e[2]);
    ray.origin.set(x + 0.5, y + 0.5, z + 0.5); ray.direction.copy(dir.set(-e[0] / len, -e[1] / len, -e[2] / len));
    const h = bvh?.raycastFirst(ray, DoubleSide, 0, len * (1 + 1e-6));
    return h ? { d: h.distance / len, tri: h.faceIndex! } : null;
  };
  const near = { point: new Vector3(), distance: 0, faceIndex: 0 };
  const boundary = buildBoundary(flags, dims, {
    q: (x, y, z, i) => cast(x, y, z, i)?.d ?? 0.5,
    normal: maskNormal(flags, dims),
    part: (x, y, z) => {
      if (names.length === 1 || !bvh) return 0;
      const h = bvh.closestPointToPoint(at.set(x + 0.5, y + 0.5, z + 0.5), near, 0, 8); return h ? triPart[h.faceIndex]! : 0;
    },
    wallVelocity: o.wallVelocity,
  }, names.length, range);
  return { dims, N: o.N, cell: o.cell, flags, boundary, partCount: names.length, partNames: names,
    frontalCells: area, refPoint: o.refPoint ?? [NX / 2, NY / 2, NZ / 2] };
}
