// Everything in SPEC 7.1 and 7.2 that comes from forces. Lattice units in, unless a name says otherwise.
import { metresOf, type RunData, type RunMeta, type Scales, scales } from './run';
import { DISCARD, estimate, type Estimate } from './statistics';
import { axleLift } from './vehicle';

type V3 = [number, number, number];
export const column = (d: Float32Array, width: number, c: number): Float64Array => { const n = Math.floor(d.length / width), o = new Float64Array(n); for (let i = 0; i < n; i++) o[i] = d[i * width + c]!; return o; };
export const timeS = (r: RunData): Float64Array => r.history.steps.map((s) => (s * r.meta.U) / r.meta.N);
/** Rows recorded after the start-up, which every average uses. */
export function settledFrom(r: RunData): number { const t = timeS(r), i = t.findIndex((x) => x > DISCARD); return i < 0 ? 0 : i; }

export interface Stats extends Estimate { min: number; max: number; rms: number; sd: number; peak: number }
export function stats(t: ArrayLike<number>, v: ArrayLike<number>, absolute?: number): Stats {
  const e = estimate(t, v, absolute); let n = 0, s = 0, ss = 0, min = Infinity, max = -Infinity;
  for (let i = 0; i < v.length; i++) if (t[i]! > DISCARD) { const x = v[i]!; n++; s += x; ss += x * x; min = Math.min(min, x); max = Math.max(max, x); }
  const m = s / n, sd = Math.sqrt(Math.max(0, ss / n - m * m)); return { ...e, min, max, rms: Math.sqrt(ss / n), sd, peak: sd ? Math.max(max - m, m - min) / sd : 0 };
}
const mean = (a: ArrayLike<number>, from: number): number => { let s = 0; for (let i = from; i < a.length; i++) s += a[i]!; return s / Math.max(1, a.length - from); };
export function meanTotals(r: RunData): number[] { const f = settledFrom(r); return Array.from({ length: 9 }, (_, c) => mean(column(r.history.total, 9, c), f)); }
export function meanParts(r: RunData): number[][] { const P = r.history.partCount, f = settledFrom(r); return Array.from({ length: P }, (_, p) => Array.from({ length: 9 }, (_, c) => mean(column(r.history.parts, 9 * P, 9 * p + c), f))); }
/** Coefficient of a lattice force. */
export const coef = (m: RunMeta, f: number): number => f / (0.5 * m.U ** 2 * ((m.user.area ?? m.frontal) / m.cell ** 2));

export const REGIONS = ['Front', 'Rear', 'Left', 'Right', 'Underside', 'Top'] as const;
/** Region by the direction the surface faces most: air arrives from -x, z is up. */
export const regionOf = (n: ArrayLike<number>, i: number): number => { const a = [Math.abs(n[i]!), Math.abs(n[i + 1]!), Math.abs(n[i + 2]!)], k = a[0]! >= a[1]! && a[0]! >= a[2]! ? 0 : a[1]! >= a[2]! ? 1 : 2; return 2 * k + (n[i + k]! > 0 ? 1 : 0); };
export function byRegion(r: RunData): { name: string; force: V3 }[] {
  const o = REGIONS.map((name) => ({ name, force: [0, 0, 0] as V3 })), { data, normal } = r.surface;
  for (let c = 0; c < r.surface.cells.length; c++) { const t = o[regionOf(normal, 3 * c)]!.force; for (let a = 0; a < 3; a++) t[a]! += data[12 * c + 4 + a]!; } return o;
}
/** Force per metre along an axis (section loads), and its running sum (build-up). Positions in metres on the object. */
export function sections(r: RunData, axis: 0 | 1 | 2, s: Scales): { x: number[]; perMetre: V3[]; sum: V3[] } {
  const n = Math.max(1, Math.ceil(r.meta.size[axis] / s.h)) + 2, bins = Array.from({ length: n }, () => [0, 0, 0] as V3);
  r.surface.cells.forEach((k, c) => { const b = Math.min(n - 1, Math.max(0, Math.floor(metresOf(r.meta, k)[axis] / s.h) + 1)); for (let a = 0; a < 3; a++) bins[b]![a]! += r.surface.data[12 * c + 4 + a]! * s.F; });
  const acc: V3 = [0, 0, 0]; return { x: bins.map((_, i) => (i - 0.5) * s.h), perMetre: bins.map((b) => b.map((v) => v / s.h) as V3), sum: bins.map((b) => { for (let a = 0; a < 3; a++) acc[a]! += b[a]!; return [...acc] as V3; }) };
}
/** Mean force in newtons on the surface inside a box given in metres on the object. The recording cells sit just outside the surface, so each is first moved onto the object's own box: a box around the whole object then holds all of the force. */
export function forceInBox(r: RunData, min: V3, max: V3, s = scales(r.meta)): V3 {
  const o: V3 = [0, 0, 0]; r.surface.cells.forEach((k, c) => { const p = metresOf(r.meta, k).map((v, a) => Math.max(0, Math.min(r.meta.size[a]!, v))); if (p.every((v, a) => v >= min[a]! - 1e-6 && v <= max[a]! + 1e-6)) for (let a = 0; a < 3; a++) o[a]! += r.surface.data[12 * c + 4 + a]! * s.F; }); return o;
}
/** Point on the line of action nearest the moment reference, in metres on the object. */
export function centreOfPressure(m: RunMeta, F: readonly number[], M: readonly number[]): V3 {
  const f2 = F[0]! ** 2 + F[1]! ** 2 + F[2]! ** 2, x = [F[1]! * M[2]! - F[2]! * M[1]!, F[2]! * M[0]! - F[0]! * M[2]!, F[0]! * M[1]! - F[1]! * M[0]!]; return x.map((v, a) => (v / f2 + m.refPoint[a]! - m.shift[a]!) * m.cell) as V3;
}
export const inObjectAxes = (m: RunMeta, F: readonly number[]): V3 => [0, 1, 2].map((c) => m.axes[0]![c]! * F[0]! + m.axes[1]![c]! * F[1]! + m.axes[2]![c]! * F[2]!) as V3;

export interface WakePlane { x: number; /** Drag from the momentum the air has lost and what the ground gave it, newtons. */ drag: number; cd: number; vortexCd: number; deficit: number; area: number; loss: number }
/**
 * Second opinion on drag: what momentum and pressure the air loses between a plane ahead of the object and one behind it.
 * The side walls and ceiling are frictionless, so they add nothing along x. The push of the ground on the air is measured and added.
 */
export function wakePlanes(r: RunData): WakePlane[] {
  const { region: { size: [X, Y, Z] }, data } = r.half, m = r.meta, s = scales(m), cp = 1.5 * m.U ** 2, dA = 4;
  const flux = (x: number): number => { let f = 0; for (let k = x, i = 0; i < Y * Z; i++, k += X) { const o = 12 * k, d = data[o + 3]! * cp; f += data[o + 3]! + 2 * (1 + d) * data[o + 4]!; } return f * dA; };
  const front = Math.floor((m.shift[0] - 0.3 * m.N) / 2), rear = (m.shift[0] + m.size[0] / m.cell) / 2, lim = Math.floor((m.dims[0] - 0.85 * m.N) / 2), up = [front - 2, front - 1, front, front + 1].reduce((a, x) => a + flux(x), 0) / 4, out: WakePlane[] = [], A = s.A / m.cell ** 2;
  for (let x = Math.ceil(rear + 0.1 * m.N / 2); x < lim; x += Math.max(1, Math.round(m.N / 48))) {
    let ground = 0; for (let c = 2 * front; c <= 2 * x; c++) ground += r.road[c]! / (0.5 * m.U ** 2); const D = up - flux(x) + ground; let vort = 0, def = 0, area = 0, loss = 0;
    for (let k = x, i = 0; i < Y * Z; i++, k += X) { const o = 12 * k, u = data[o]!, v = data[o + 1]!, w = data[o + 2]!, pt = data[o + 3]! + u * u + v * v + w * w; vort += v * v + w * w; if (pt < 0.9) { area += dA; def = Math.max(def, 1 - u); loss += (1 - pt) * dA; } }
    out.push({ x: (2 * x + 1 - m.shift[0]) * m.cell, cd: D / A, drag: (D / A) * s.q * s.A, vortexCd: (vort * dA) / A, deficit: def, area: area * m.cell ** 2, loss: loss / A });
  }
  return out;
}
/** The two opinions side by side. The wake value is the average over planes from 0.5 to 1.2 lengths behind. */
export function secondOpinion(r: RunData): { surface: number; wake: number; difference: number } {
  // Precision runs do not record friction on the ground, so this balance would be wrong there.
  if (r.meta.mode === 'precision' && r.meta.ground !== 'none') return { surface: NaN, wake: NaN, difference: NaN };
  const p = wakePlanes(r), S = Math.max(...r.meta.size), end = r.meta.size[0], q = p.filter((w) => w.x > end + 0.5 * S && w.x < end + 1.2 * S), use = q.length ? q : p, wake = use.reduce((a, w) => a + w.cd, 0) / Math.max(1, use.length), surface = coef(r.meta, meanTotals(r)[0]!);
  return { surface, wake, difference: Math.abs(wake / surface - 1) };
}

export function axles(r: RunData): { front: number; rear: number; wheelbase: number; frontX: number } | null {
  const x = r.meta.wheels.map((w) => w.center[0]); if (r.meta.type !== 'vehicle') return null;
  const a = r.meta.placement.axles, lo = x.length ? Math.min(...x) : a ? r.meta.shift[0] + a.front / r.meta.cell : NaN, hi = x.length ? Math.max(...x) : a ? r.meta.shift[0] + a.rear / r.meta.cell : NaN; if (!(hi - lo > 1)) return null;
  const t = meanTotals(r); return { ...axleLift(t, t.slice(3), hi - lo), wheelbase: (hi - lo) * r.meta.cell, frontX: (lo - r.meta.shift[0]) * r.meta.cell };
}
/** Fastest steady speed in m/s: the V that solves P = 1/2 rho CdA V^3 + Crr m g V. */
export function topSpeed(cdA: number, rho: number, P: number, mass: number, crr: number): number {
  let lo = 0, hi = 1000; for (let i = 0; i < 80; i++) { const v = (lo + hi) / 2; if (0.5 * rho * cdA * v ** 3 + crr * mass * 9.80665 * v < P) lo = v; else hi = v; } return (lo + hi) / 2;
}
/** Speed over time when coasting from V, in m/s per second of time. */
export function coastDown(cdA: number, rho: number, mass: number, crr: number, V: number, dt = 0.5): { t: number[]; v: number[] } {
  const t = [0], v = [V]; while (v[v.length - 1]! > 1 && t.length < 4000) { const u = v[v.length - 1]!; t.push(t[t.length - 1]! + dt); v.push(Math.max(0, u - dt * ((0.5 * rho * cdA * u * u) / mass + crr * 9.80665))); } return { t, v };
}
export const terminalSpeed = (cdA: number, rho: number, mass: number): number => Math.sqrt((2 * mass * 9.80665) / (rho * cdA));
