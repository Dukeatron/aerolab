// Puts an imported model into the tunnel and voxelizes it (SPEC 4.2 to 4.4).
import type { ImportedModel, Part } from '../import/types';
import type { ObjectType, Understanding, Vec3 } from '../import/understand';
import type { Ground, VoxelModel } from '../solver/types';
import { type Tunnel, tunnel } from './tunnel';
import { voxelize } from './voxelize';

export interface Wheel { part: number; center: Vec3; radius: number; width: number }
export interface Placement {
  type: ObjectType;
  unit: number;
  up: 'x' | 'y' | 'z'; forward: 'x' | 'y' | 'z';
  /** True when the object faces the negative end of its forward axis. */
  flipForward?: boolean; flipUp?: boolean;
  /** Degrees. Positive pitch is nose up. */
  yaw?: number; pitch?: number; roll?: number;
  ground: Ground;
  /** Metres between the ground and the lowest point. */
  clearance?: number;
  hidden: ReadonlySet<number>;
  wheels: readonly number[];
  spinWheels?: boolean;
  seal?: number;
}
export interface Placed {
  model: VoxelModel; tunnel: Tunnel; sealed: Uint32Array; wheels: Wheel[];
  /** Metres. */
  size: Vec3; frontal: number; warnings: string[];
  /** Triangles in cells, for display. */
  positions: Float32Array; index: Uint32Array; triPart: Uint16Array;
}
export const defaults = (u: Understanding): Placement => ({
  type: u.type, unit: u.unit, up: u.up, forward: u.forward, hidden: new Set(u.hidden.map((h) => h.part)), wheels: u.wheels,
  ground: u.type === 'vehicle' ? 'moving' : u.type === 'standing' ? 'fixed' : 'none', spinWheels: u.type === 'vehicle', seal: 1,
});

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mul = (a: Vec3[], b: Vec3[]): Vec3[] => a.map((r) => [0, 1, 2].map((c) => r[0] * b[0]![c]! + r[1] * b[1]![c]! + r[2] * b[2]![c]!) as Vec3);

/** File axes to tunnel axes: the nose points upstream (-x) and up is +z, then roll, pitch and yaw. */
export function rotation(p: Placement): Vec3[] {
  const unit = (a: string, s: number): Vec3 => ['x', 'y', 'z'].map((c) => (c === a ? s : 0)) as Vec3;
  const z = unit(p.up, p.flipUp ? -1 : 1), x = unit(p.forward === p.up ? (p.up === 'x' ? 'y' : 'x') : p.forward, p.flipForward ? 1 : -1), y = cross(z, x);
  const [r, t, w] = [p.roll ?? 0, p.pitch ?? 0, p.yaw ?? 0].map((d) => (d * Math.PI) / 180) as Vec3;
  const c = Math.cos, s = Math.sin;
  const R: Vec3[] = [[1, 0, 0], [0, c(r), -s(r)], [0, s(r), c(r)]], T: Vec3[] = [[c(t), 0, s(t)], [0, 1, 0], [-s(t), 0, c(t)]], Y: Vec3[] = [[c(w), -s(w), 0], [s(w), c(w), 0], [0, 0, 1]];
  return mul(Y, mul(T, mul(R, [x, y, z])));
}

/** Points have no surface, so each becomes a small solid just wide enough to touch its neighbours. */
function solidify(p: Part): Part {
  const n = p.positions.length / 3, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.positions.length; i++) { lo[i % 3] = Math.min(lo[i % 3]!, p.positions[i]!); hi[i % 3] = Math.max(hi[i % 3]!, p.positions[i]!); }
  const [a, b, c] = hi.map((v, i) => v - lo[i]!) as Vec3, r = 1.2 * Math.sqrt((2 * (a * b + b * c + a * c)) / n) || 1e-3;
  const pos = new Float32Array(n * 18), idx = new Uint32Array(n * 24), F = [0, 2, 4, 2, 1, 4, 1, 3, 4, 3, 0, 4, 2, 0, 5, 1, 2, 5, 3, 1, 5, 0, 3, 5];
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 6; k++) for (let d = 0; d < 3; d++) pos[18 * i + 3 * k + d] = p.positions[3 * i + d]! + (k >> 1 === d ? (k & 1 ? -r : r) : 0);
    for (let k = 0; k < 24; k++) idx[24 * i + k] = 6 * i + F[k]!;
  }
  return { name: p.name, positions: pos, index: idx };
}

/** Projected area along x, on a 512-cell grid. */
export function projectedArea(v: Float32Array, idx: Uint32Array, box: { min: Vec3; max: Vec3 }): number {
  const G = 512, h = Math.max(box.max[1] - box.min[1], box.max[2] - box.min[2]) / G || 1, hit = new Uint8Array(G * G);
  for (let t = 0; t < idx.length; t += 3) {
    const p = [0, 1, 2].map((c) => { const i = idx[t + c]! * 3; return [(v[i + 1]! - box.min[1]) / h - 0.5, (v[i + 2]! - box.min[2]) / h - 0.5] as const; });
    const [a, b, c] = p as [readonly [number, number], readonly [number, number], readonly [number, number]];
    const det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]); if (Math.abs(det) < 1e-12) continue;
    const y1 = Math.min(G - 1, Math.floor(Math.max(a[1], b[1], c[1]))), x1 = Math.min(G - 1, Math.floor(Math.max(a[0], b[0], c[0])));
    for (let y = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]))); y <= y1; y++) for (let x = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]))); x <= x1; x++) {
      const s = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / det, r = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / det;
      if (s >= -1e-6 && r >= -1e-6 && s + r <= 1 + 1e-6) hit[y * G + x] = 1;
    }
  }
  return hit.reduce((a, b) => a + b, 0) * h * h;
}

/** Share of each part's surface cells that sit on solid under 3 cells thick. */
function thinShare(m: VoxelModel): number[] {
  const [NX, NY] = m.dims, step = [1, NX, NX * NY], thin = new Float64Array(m.partCount), all = new Float64Array(m.partCount);
  for (let o = 0; o < m.boundary.length; o += 20) {
    const k = m.boundary[o]!, mask = m.boundary[o + 1]!; if (k === 0xffffffff || !(mask & 0x7e)) continue;
    let least = Infinity;
    for (let i = 1; i < 7; i++) if (mask & (1 << i)) { const d = (i & 1 ? -1 : 1) * step[(i - 1) >> 1]!; let run = 1; while (run < 3 && m.flags[k + d * (run + 1)] === 1) run++; least = Math.min(least, run); }
    all[m.boundary[o + 2]!]!++; if (least < 3) thin[m.boundary[o + 2]!]!++;
  }
  return Array.from(all, (a, i) => (a ? thin[i]! / a : 0));
}

export function place(imported: ImportedModel, p: Placement, N: number, U = 0.1): Placed {
  const shown = imported.parts.map((part, i) => ({ part: part.points ? solidify(part) : part, i })).filter(({ i }) => !p.hidden.has(i));
  const M = rotation(p), warnings: string[] = [], corners = shown.reduce((a, s) => a + s.part.positions.length, 0);
  if (imported.parts.some((q) => q.points)) warnings.push('This file has points but no faces, so an approximate surface is used.');
  const v = new Float32Array(corners), idx = new Uint32Array(shown.reduce((a, s) => a + (s.part.index?.length ?? Math.floor(s.part.positions.length / 9) * 3), 0)), tri = new Uint16Array(idx.length / 3);
  // Past 1,024 parts, the smallest share one entry.
  const rank = [...shown.keys()].sort((a, b) => shown[b]!.part.positions.length - shown[a]!.part.positions.length), slot = new Map(rank.map((s, r) => [s, Math.min(r, 1023)]));
  const names = rank.slice(0, 1024).map((s) => shown[s]!.part.name); if (rank.length > 1024) names[1023] = 'Small parts';
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity], boxes = shown.map(() => ({ min: [Infinity, Infinity, Infinity] as Vec3, max: [-Infinity, -Infinity, -Infinity] as Vec3 }));
  let at = 0, ti = 0;
  shown.forEach(({ part }, s) => {
    const q = part.positions, first = at / 3;
    for (let i = 0; i + 2 < q.length; i += 3) for (let a = 0; a < 3; a++) {
      const w = (M[a]![0] * q[i]! + M[a]![1] * q[i + 1]! + M[a]![2] * q[i + 2]!) * p.unit; v[at++] = w;
      if (w < min[a]!) min[a] = w; if (w > max[a]!) max[a] = w; if (w < boxes[s]!.min[a]!) boxes[s]!.min[a] = w; if (w > boxes[s]!.max[a]!) boxes[s]!.max[a] = w;
    }
    const n = part.index?.length ?? Math.floor(q.length / 9) * 3;
    for (let i = 0; i + 2 < n; i += 3) { for (let c = 0; c < 3; c++) idx[ti * 3 + c] = first + (part.index ? part.index[i + c]! : i + c); tri[ti++] = slot.get(s)!; }
  });
  const size = [0, 1, 2].map((a) => max[a]! - min[a]!) as Vec3;
  const frontal = projectedArea(v, idx, { min, max }), wheelSet = new Set(p.wheels);
  const t = tunnel(size, frontal, N, p.ground, p.clearance ?? 0), h = t.cell;
  // Tyres sink about one cell into the ground, so no false gap forms under them.
  const onWheels = p.type === 'vehicle' && p.ground !== 'none' && !p.clearance && wheelSet.size > 0;
  const shift = [t.origin[0], t.origin[1], t.origin[2] - (onWheels ? 1 : 0)];
  for (let i = 0; i < v.length; i++) v[i] = (v[i]! - min[i % 3]!) / h + shift[i % 3]!;
  const cells = (w: Vec3): Vec3 => w.map((c, a) => (c - min[a]!) / h + shift[a]!) as Vec3;
  const wheels: Wheel[] = shown.flatMap(({ i }, s) => {
    if (!wheelSet.has(i)) return [];
    const a = cells(boxes[s]!.min), b = cells(boxes[s]!.max);
    return [{ part: slot.get(s)!, center: a.map((c, d) => (c + b[d]!) / 2) as Vec3, radius: (b[2] - a[2]) / 2, width: b[1] - a[1] }];
  });
  const spin = new Map(wheels.map((w) => [w.part, w])), front = wheels.length ? Math.min(...wheels.map((w) => w.center[0])) : 0;
  const r = voxelize({
    positions: v, index: idx, triPart: tri, partNames: names, dims: t.dims, N, cell: h, seal: p.seal ?? 1,
    refPoint: p.type === 'vehicle' ? [wheels.length ? front : shift[0]!, t.dims[1] / 2, 0] : cells([0, 1, 2].map((a) => (min[a]! + max[a]!) / 2) as Vec3),
    // The contact patch moves with the ground (+x), the top of the tyre against it.
    wallVelocity: p.spinWheels && wheels.length ? (x, _y, z, part, out) => {
      const w = spin.get(part); out[0] = w ? (-U * (z + 0.5 - w.center[2])) / w.radius : 0; out[1] = 0; out[2] = w ? (U * (x + 0.5 - w.center[0])) / w.radius : 0;
    } : undefined,
  });
  thinShare(r.model).forEach((share, i) => { if (share > 0.5) warnings.push(`${names[i]} is under 3 cells thick. Use a finer grid for reliable results.`); });
  return { model: r.model, tunnel: t, sealed: r.sealed, wheels, size, frontal, warnings, positions: v, index: idx, triPart: tri };
}
