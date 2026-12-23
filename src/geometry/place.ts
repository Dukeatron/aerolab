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
  /** Wheels that are one piece with the body: cylinders given in metres from the nose, mirrored left and right. */
  axles?: { front: number; rear: number; radius: number; width: number };
  /** Round parts turning at a chosen speed about their own axis; positive is right-handed. */
  spins?: { part: number; rpm: number }[];
  /** One part turned about its own middle, nose up positive, for example a wing. */
  tilt?: { part: number; degrees: number };
  /** The file was split into loose pieces, so part numbers count pieces. */
  split?: boolean;
  /** Parts whose gaps stay open. */
  noSeal?: ReadonlySet<number>;
}
/** The model turned and scaled, in metres, with its lowest corner at the origin. */
export interface Arranged {
  positions: Float32Array; index: Uint32Array; triPart: Uint16Array; names: string[];
  /** Imported part index to voxel part index. */
  slot: Map<number, number>;
  boxes: { part: number; min: Vec3; max: Vec3 }[];
  size: Vec3;
  /** Projected area along the flow, square metres. */
  frontal: number; warnings: string[];
}
export interface Placed {
  model: VoxelModel; tunnel: Tunnel; sealed: Uint32Array; wheels: Wheel[]; warnings: string[];
  /** cell = metres / tunnel.cell + shift */
  shift: Vec3;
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

export function arrange(imported: ImportedModel, p: Placement): Arranged {
  const shown = imported.parts.map((part, i) => ({ part: part.points ? solidify(part) : part, i })).filter(({ i }) => !p.hidden.has(i));
  const M = rotation(p), warnings: string[] = [], corners = shown.reduce((a, s) => a + s.part.positions.length, 0);
  if (imported.parts.some((q) => q.points)) warnings.push('This file has points but no faces, so an approximate surface is used.');
  const v = new Float32Array(corners), idx = new Uint32Array(shown.reduce((a, s) => a + (s.part.index?.length ?? Math.floor(s.part.positions.length / 9) * 3), 0)), tri = new Uint16Array(idx.length / 3);
  // Past 1,024 parts, the smallest share one entry.
  const rank = [...shown.keys()].sort((a, b) => shown[b]!.part.positions.length - shown[a]!.part.positions.length), slotOf = new Map(rank.map((s, r) => [s, Math.min(r, 1023)]));
  const names = rank.slice(0, 1024).map((s) => shown[s]!.part.name); if (rank.length > 1024) names[1023] = 'Small parts';
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  const boxes = shown.map(({ i }) => ({ part: i, min: [Infinity, Infinity, Infinity] as Vec3, max: [-Infinity, -Infinity, -Infinity] as Vec3 }));
  let at = 0, ti = 0;
  shown.forEach(({ part }, s) => {
    const q = part.positions, first = at / 3, b = boxes[s]!;
    for (let i = 0; i + 2 < q.length; i += 3) for (let a = 0; a < 3; a++) {
      const w = (M[a]![0] * q[i]! + M[a]![1] * q[i + 1]! + M[a]![2] * q[i + 2]!) * p.unit; v[at++] = w;
      if (w < b.min[a]!) b.min[a] = w; if (w > b.max[a]!) b.max[a] = w;
    }
    if (p.tilt?.degrees && p.tilt.part === shown[s]!.i) { // about the part's own cross-flow axis, through the middle of its box
      const [x0, z0] = [(b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2], c = Math.cos((p.tilt.degrees * Math.PI) / 180), k = Math.sin((p.tilt.degrees * Math.PI) / 180); for (let a = 0; a < 3; a++) { b.min[a] = Infinity; b.max[a] = -Infinity; }
      for (let i = 3 * first; i < at; i += 3) { const x = v[i]! - x0, z = v[i + 2]! - z0; v[i] = x0 + c * x + k * z; v[i + 2] = z0 - k * x + c * z; for (let a = 0; a < 3; a++) { b.min[a] = Math.min(b.min[a]!, v[i + a]!); b.max[a] = Math.max(b.max[a]!, v[i + a]!); } }
    }
    for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a]!, b.min[a]!); max[a] = Math.max(max[a]!, b.max[a]!); }
    const n = part.index?.length ?? Math.floor(q.length / 9) * 3;
    for (let i = 0; i + 2 < n; i += 3) { for (let c = 0; c < 3; c++) idx[ti * 3 + c] = first + (part.index ? part.index[i + c]! : i + c); tri[ti++] = slotOf.get(s)!; }
  });
  for (let i = 0; i < v.length; i++) v[i] = v[i]! - min[i % 3]!;
  for (const b of boxes) for (let a = 0; a < 3; a++) { b.min[a] = b.min[a]! - min[a]!; b.max[a] = b.max[a]! - min[a]!; }
  const size = [0, 1, 2].map((a) => max[a]! - min[a]!) as Vec3;
  return { positions: v, index: idx, triPart: tri, names, slot: new Map(shown.map(({ i }, s) => [i, slotOf.get(s)!])), boxes, size,
    frontal: projectedArea(v, idx, { min: [0, 0, 0], max: size }), warnings };
}

/** The four wheels an axle setting stands for, in metres, with the outer faces level with the sides of the car. */
export const axleCylinders = (a: NonNullable<Placement['axles']>, size: Vec3): { center: Vec3; radius: number; width: number }[] =>
  [a.front, a.rear].flatMap((x) => [a.width / 2, size[1] - a.width / 2].map((y) => ({ center: [x, y, a.radius] as Vec3, radius: a.radius, width: a.width })));

export function voxelizeArranged(m: Arranged, p: Placement, N: number, U = 0.1, V = 0): Placed {
  const warnings = [...m.warnings], wheelSet = new Set(p.wheels), t = tunnel(m.size, m.frontal, N, p.ground, p.clearance ?? 0), h = t.cell;
  // Tyres sink about one cell into the ground, so no false gap forms under them.
  const onWheels = p.type === 'vehicle' && p.ground !== 'none' && !p.clearance && (wheelSet.size > 0 || !!p.axles);
  const shift: Vec3 = [t.origin[0], t.origin[1], t.origin[2] - (onWheels ? 1 : 0)], cells = (w: Vec3): Vec3 => w.map((c, a) => c / h + shift[a]!) as Vec3;
  const v = m.positions.map((c, i) => c / h + shift[i % 3]!);
  const wheels: Wheel[] = m.boxes.filter((b) => wheelSet.has(b.part)).map((b) => {
    const lo = cells(b.min), hi = cells(b.max);
    return { part: m.slot.get(b.part)!, center: lo.map((c, d) => (c + hi[d]!) / 2) as Vec3, radius: (hi[2] - lo[2]) / 2, width: hi[1] - lo[1] };
  });
  const spin = new Map(wheels.map((w) => [w.part, w])), front = wheels.length ? Math.min(...wheels.map((w) => w.center[0])) : 0;
  const rolls = p.type === 'vehicle' && p.axles && !wheels.length ? axleCylinders(p.axles, m.size).map((w) => ({ center: cells(w.center), radius: w.radius / h, width: w.width / h })) : [];
  // The axis of a round part is the direction whose other two sizes match best.
  const turning = new Map((p.spins ?? []).filter((q) => V > 0 && !wheelSet.has(q.part)).flatMap((q) => { const b = m.boxes.find((x) => x.part === q.part); if (!b || !q.rpm) return []; const lo = cells(b.min), hi = cells(b.max), d = lo.map((c, a) => hi[a]! - c), odd = [0, 1, 2].map((a) => Math.abs(d[(a + 1) % 3]! - d[(a + 2) % 3]!)), axis = odd.indexOf(Math.min(...odd));
    let k = ((q.rpm * 2 * Math.PI) / 60) * (h / V) * U; const rim = (Math.abs(k) * Math.max(d[(axis + 1) % 3]!, d[(axis + 2) % 3]!)) / 2; if (rim > 0.25) { warnings.push(`${m.names[m.slot.get(q.part)!]} turns too fast for this wind speed, so it was slowed to ${Math.round((q.rpm * 0.25) / rim).toLocaleString('en')} rpm.`); k *= 0.25 / rim; }
    const w: Vec3 = [0, 0, 0]; w[axis] = k; return [[m.slot.get(q.part)!, { w, c: lo.map((c, a) => (c + hi[a]!) / 2) as Vec3 }] as const]; }));
  const yaw = ((p.yaw ?? 0) * Math.PI) / 180, ax = -Math.sin(yaw), ay = Math.cos(yaw);
  const r = voxelize({
    positions: v, index: m.index, triPart: m.triPart, partNames: m.names, dims: t.dims, N, cell: h, seal: p.seal ?? 1,
    noSeal: p.noSeal && new Set([...p.noSeal].flatMap((i) => m.slot.get(i) ?? [])),
    refPoint: p.type === 'vehicle' ? [wheels.length ? front : rolls[0]?.center[0] ?? shift[0], t.dims[1] / 2, 0] : cells(m.size.map((c) => c / 2) as Vec3),
    // omega x r about the axle. The contact patch moves with the ground (+x), the top of the tyre against it.
    wallVelocity: turning.size || (p.spinWheels && (wheels.length || rolls.length)) ? (x, y, z, part, out) => {
      const t2 = turning.get(part); if (t2) { const v3 = cross(t2.w, [x + 0.5 - t2.c[0], y + 0.5 - t2.c[1], z + 0.5 - t2.c[2]]); out[0] = v3[0]; out[1] = v3[1]; out[2] = v3[2]; return; }
      const w = !p.spinWheels ? undefined : spin.get(part) ?? rolls.find((c) => Math.hypot(x + 0.5 - c.center[0], z + 0.5 - c.center[2]) < c.radius + 1 && Math.abs(y + 0.5 - c.center[1]) < c.width / 2 + 1); out.fill(0); if (!w) return;
      const k = -U / w.radius, rx = x + 0.5 - w.center[0], ry = y + 0.5 - w.center[1], rz = z + 0.5 - w.center[2];
      out[0] = k * ay * rz; out[1] = -k * ax * rz; out[2] = k * (ax * ry - ay * rx);
    } : undefined,
  });
  const thin = thinShare(r.model).flatMap((share, i) => (share > 0.5 ? [m.names[i]!] : []));
  if (thin.length > 3) warnings.push(`${thin.length} parts are under 3 cells thick. Use a finer grid, or test one part alone.`);
  else for (const n of thin) warnings.push(`${n} is under 3 cells thick. Use a finer grid for reliable results.`);
  return { model: r.model, tunnel: t, sealed: r.sealed, wheels, warnings, shift };
}

/** The object alone as solid cells, N along its longest side, with a little air around it. No tunnel, so fine grids stay small. */
export function solidArranged(m: Arranged, p: Placement, N: number): { flags: Uint8Array; dims: Vec3; cell: number; shift: Vec3 } {
  const cell = Math.max(...m.size) / N, shift: Vec3 = [8, 8, 8], dims = m.size.map((s) => Math.ceil(s / cell) + 16) as Vec3;
  const r = voxelize({ positions: m.positions.map((c, i) => c / cell + shift[i % 3]!), index: m.index, triPart: m.triPart, partNames: m.names, dims, N, cell, seal: p.seal ?? 1, noSeal: p.noSeal && new Set([...p.noSeal].flatMap((i) => m.slot.get(i) ?? [])), refPoint: [0, 0, 0] }); return { flags: r.model.flags, dims, cell, shift };
}
export const place = (imported: ImportedModel, p: Placement, N: number, U = 0.1, V = 0): Placed & Pick<Arranged, 'size' | 'frontal' | 'index'> => {
  const a = arrange(imported, p); return { ...voxelizeArranged(a, p, N, U, V), size: a.size, frontal: a.frontal, index: a.index };
};
