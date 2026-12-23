// Fields in the air (SPEC 7.4), computed on demand from the stored averages. Velocity in units of U, lengths in S.
import type { VolumeStats } from '../record/recorder';

export type Class = 'Resolved' | 'Modelled' | 'Indicative';
export interface FieldDef { id: string; name: string; /** What to multiply by for real units. */ unit: '' | 'V' | 'q' | 'V2' | 'V/S' | 'V2/S2' | 'V2/S'; signed: boolean; cls: Class; formula: string; plain: string }
const F = (id: string, name: string, unit: FieldDef['unit'], signed: boolean, cls: Class, formula: string, plain: string): FieldDef => ({ id, name, unit, signed, cls, formula, plain });
export const FIELDS: FieldDef[] = [
  F('speed', 'Air speed', 'V', false, 'Resolved', '|u|', 'How fast the air moves on average.'), F('u', 'Velocity along the flow', 'V', true, 'Resolved', 'u', 'Speed in the wind direction. Negative means the air flows backwards.'),
  F('v', 'Velocity sideways', 'V', true, 'Resolved', 'v', 'Sideways air speed.'), F('w', 'Velocity upwards', 'V', true, 'Resolved', 'w', 'Upward air speed.'),
  F('p', 'Pressure', 'q', true, 'Resolved', '(p - p0) / q', 'Pressure above or below the surrounding air.'), F('pt', 'Total pressure', 'q', true, 'Resolved', 'Cp + |u|² / V²', 'Pressure plus the energy of motion.'),
  F('loss', 'Total pressure loss', 'q', false, 'Resolved', '1 - Cpt', 'Energy the air has lost. High in the wake.'),
  F('vortx', 'Vorticity along the flow', 'V/S', true, 'Resolved', '∂w/∂y - ∂v/∂z', 'Spin about the wind direction.'), F('vorty', 'Vorticity sideways', 'V/S', true, 'Resolved', '∂u/∂z - ∂w/∂x', 'Spin about the sideways axis.'), F('vortz', 'Vorticity upwards', 'V/S', true, 'Resolved', '∂v/∂x - ∂u/∂y', 'Spin about the vertical axis.'),
  F('vort', 'Vorticity', 'V/S', false, 'Resolved', '|∇ × u|', 'How strongly the air spins.'), F('q', 'Q-criterion', 'V2/S2', true, 'Resolved', '½ (|Ω|² - |S|²)', 'Positive inside swirling vortices.'), F('l2', 'Lambda-2', 'V2/S2', true, 'Resolved', 'middle eigenvalue of S² + Ω²', 'Negative inside vortex cores.'),
  F('helicity', 'Helicity', 'V2/S', true, 'Resolved', 'u · (∇ × u)', 'Corkscrew motion, and which way it turns.'), F('strain', 'Strain rate', 'V/S', false, 'Resolved', '√(2 S:S)', 'How strongly the air is stretched or sheared.'),
  F('urms', 'Fluctuation along the flow', 'V', false, 'Resolved', '√<u′u′>', 'Unsteadiness in the wind direction.'), F('vrms', 'Fluctuation sideways', 'V', false, 'Resolved', '√<v′v′>', 'Sideways unsteadiness.'), F('wrms', 'Fluctuation upwards', 'V', false, 'Resolved', '√<w′w′>', 'Vertical unsteadiness.'),
  F('uu', 'Reynolds stress uu', 'V2', false, 'Resolved', '<u′u′>', 'Turbulent mixing term.'), F('vv', 'Reynolds stress vv', 'V2', false, 'Resolved', '<v′v′>', 'Turbulent mixing term.'), F('ww', 'Reynolds stress ww', 'V2', false, 'Resolved', '<w′w′>', 'Turbulent mixing term.'),
  F('uv', 'Reynolds stress uv', 'V2', true, 'Resolved', '<u′v′>', 'Sideways turbulent transport of speed.'), F('uw', 'Reynolds stress uw', 'V2', true, 'Resolved', '<u′w′>', 'Vertical turbulent transport of speed.'), F('vw', 'Reynolds stress vw', 'V2', true, 'Resolved', '<v′w′>', 'Turbulent mixing term.'),
  F('tke', 'Turbulent kinetic energy', 'V2', false, 'Resolved', '½ (<u′u′> + <v′v′> + <w′w′>)', 'Energy in the unsteady motion.'), F('intensity', 'Turbulence intensity', '', false, 'Resolved', '√(⅔ k) / V', 'Unsteadiness as a share of the wind speed.'),
  F('prms', 'Pressure fluctuation', 'q', false, 'Resolved', '√<p′p′> / q', 'How much the pressure flickers.'), F('pskew', 'Pressure skewness', '', true, 'Indicative', '<p′³> / <p′²>^1.5', 'Whether flickers are mostly suction or mostly pressure.'),
  F('modelled', 'Modelled share of turbulence', '', false, 'Indicative', 'k_model / (k_model + k)', 'How much of the turbulence is too small for the grid and is estimated instead.'),
];
export const fieldDef = (id: string): FieldDef => FIELDS.find((f) => f.id === id)!;

/** Velocity gradient (units of V/S) at cell o, using only air on each side. g[a][b] = d u_a / d x_b. */
export function gradient(s: VolumeStats, N: number, x: number, y: number, z: number, g: Float64Array): void {
  const [X, Y, Z] = s.region.size, d = s.data, at = (z * Y + y) * X + x, k = N / s.region.step, st = [1, X, X * Y], pos = [x, y, z], lim = [X, Y, Z], air = (c: number) => d[12 * c + 4]! + d[12 * c + 5]! + d[12 * c + 6]! > 0;
  for (let b = 0; b < 3; b++) { const hi = pos[b]! < lim[b]! - 1 && air(at + st[b]!) ? at + st[b]! : at, lo = pos[b]! > 0 && air(at - st[b]!) ? at - st[b]! : at, w = (hi !== at ? 1 : 0) + (lo !== at ? 1 : 0); for (let a = 0; a < 3; a++) g[3 * a + b] = w ? ((d[12 * hi + a]! - d[12 * lo + a]!) * k) / w : 0; }
}
/** Middle eigenvalue of a symmetric 3x3 matrix. */
export function middleEigen(a: number, b: number, c: number, d: number, e: number, f: number): number { // [[a d e][d b f][e f c]]
  const q = (a + b + c) / 3, p2 = (a - q) ** 2 + (b - q) ** 2 + (c - q) ** 2 + 2 * (d * d + e * e + f * f); if (p2 < 1e-30) return q; const p = Math.sqrt(p2 / 6), A = (a - q) / p, B = (b - q) / p, K = (c - q) / p, D = d / p, E = e / p, G = f / p;
  const r = Math.max(-1, Math.min(1, (A * (B * K - G * G) - D * (D * K - G * E) + E * (D * G - B * E)) / 2)), t = Math.acos(r) / 3, hi = q + 2 * p * Math.cos(t), lo = q + 2 * p * Math.cos(t + (2 * Math.PI) / 3); return 3 * q - hi - lo;
}
const GRAD = new Set(['vortx', 'vorty', 'vortz', 'vort', 'q', 'l2', 'helicity', 'strain', 'modelled']);
export function field(id: string, s: VolumeStats, N: number): Float32Array {
  const [X, Y, Z] = s.region.size, d = s.data, out = new Float32Array(X * Y * Z), g = new Float64Array(9), grad = GRAD.has(id);
  for (let z = 0, c = 0; z < Z; z++) for (let y = 0; y < Y; y++) for (let x = 0; x < X; x++, c++) {
    const o = 12 * c, u = d[o]!, v = d[o + 1]!, w = d[o + 2]!, p = d[o + 3]!, uu = d[o + 4]!, vv = d[o + 5]!, ww = d[o + 6]!; if (uu + vv + ww === 0) continue; // solid
    const a = Math.max(0, uu - u * u), b = Math.max(0, vv - v * v), e = Math.max(0, ww - w * w), k = (a + b + e) / 2; let r = 0;
    if (grad) { gradient(s, N, x, y, z, g); const wx = g[7]! - g[5]!, wy = g[2]! - g[6]!, wz = g[3]! - g[1]!, sxy = (g[1]! + g[3]!) / 2, sxz = (g[2]! + g[6]!) / 2, syz = (g[5]! + g[7]!) / 2, S2 = g[0]! ** 2 + g[4]! ** 2 + g[8]! ** 2 + 2 * (sxy ** 2 + sxz ** 2 + syz ** 2), W2 = (wx * wx + wy * wy + wz * wz) / 2;
      if (id === 'vortx') r = wx; else if (id === 'vorty') r = wy; else if (id === 'vortz') r = wz; else if (id === 'vort') r = Math.sqrt(2 * W2); else if (id === 'q') r = (W2 - S2) / 2; else if (id === 'helicity') r = u * wx + v * wy + w * wz; else if (id === 'strain') r = Math.sqrt(2 * S2);
      else if (id === 'modelled') { const ks = (0.173 / N) ** 2 * 2 * S2 / 0.3; r = ks + k > 0 ? ks / (ks + k) : 0; }
      else { const m = (i: number, j: number) => { let t = 0; for (let n = 0; n < 3; n++) t += g[3 * i + n]! * g[3 * n + j]!; return t; }; r = middleEigen(m(0, 0), m(1, 1), m(2, 2), (m(0, 1) + m(1, 0)) / 2, (m(0, 2) + m(2, 0)) / 2, (m(1, 2) + m(2, 1)) / 2); } }
    else switch (id) { case 'speed': r = Math.hypot(u, v, w); break; case 'u': r = u; break; case 'v': r = v; break; case 'w': r = w; break; case 'p': r = p; break; case 'pt': r = p + u * u + v * v + w * w; break; case 'loss': r = 1 - p - u * u - v * v - w * w; break;
      case 'urms': r = Math.sqrt(a); break; case 'vrms': r = Math.sqrt(b); break; case 'wrms': r = Math.sqrt(e); break; case 'uu': r = a; break; case 'vv': r = b; break; case 'ww': r = e; break; case 'uv': r = d[o + 8]! - u * v; break; case 'uw': r = d[o + 9]! - u * w; break; case 'vw': r = d[o + 10]! - v * w; break;
      case 'tke': r = k; break; case 'intensity': r = Math.sqrt((2 * k) / 3); break; case 'prms': r = Math.sqrt(Math.max(0, d[o + 7]! - p * p)); break; case 'pskew': { const s2 = d[o + 7]! - p * p; r = s2 > 1e-8 ? (d[o + 11]! - 3 * p * d[o + 7]! + 2 * p ** 3) / s2 ** 1.5 : 0; break; } default: throw new Error(`Unknown field ${id}`); }
    out[c] = r;
  }
  return out;
}
/** Value at a point in cells, trilinear. NaN outside. */
export function sample(f: Float32Array, s: VolumeStats, x: number, y: number, z: number): number {
  const { min, size: [X, Y, Z], step } = s.region, p = [(x - min[0]) / step - 0.5, (y - min[1]) / step - 0.5, (z - min[2]) / step - 0.5]; if (p[0]! < -0.5 || p[1]! < -0.5 || p[2]! < -0.5 || p[0]! > X - 0.5 || p[1]! > Y - 0.5 || p[2]! > Z - 0.5) return NaN;
  const c = (v: number, n: number): [number, number, number] => { const a = Math.max(0, Math.min(n - 1, v)), i = Math.min(Math.max(0, n - 2), Math.floor(a)); return [i, Math.min(n - 1, i + 1), a - i]; }, [x0, x1, fx] = c(p[0]!, X), [y0, y1, fy] = c(p[1]!, Y), [z0, z1, fz] = c(p[2]!, Z), v = (i: number, j: number, k: number) => f[(k * Y + j) * X + i]!;
  const l = (a: number, b: number, t: number) => a + (b - a) * t; return l(l(l(v(x0, y0, z0), v(x1, y0, z0), fx), l(v(x0, y1, z0), v(x1, y1, z0), fx), fy), l(l(v(x0, y0, z1), v(x1, y0, z1), fx), l(v(x0, y1, z1), v(x1, y1, z1), fx), fy), fz);
}
/** Flow rate through a plane across an axis, in units of V times S squared, within a box given in cells. */
export function flowRate(s: VolumeStats, N: number, axis: 0 | 1 | 2, at: number, lo: readonly number[], hi: readonly number[]): number {
  const { region: { min, size, step }, data } = s, [X, Y] = size, i = Math.floor((at - min[axis]!) / step), [b, c] = [(axis + 1) % 3, (axis + 2) % 3] as [number, number]; let q = 0; if (i < 0 || i >= size[axis]!) return NaN;
  for (let j = 0; j < size[b]!; j++) for (let k = 0; k < size[c]!; k++) { const pb = min[b]! + (j + 0.5) * step, pc = min[c]! + (k + 0.5) * step; if (pb < lo[b]! || pb > hi[b]! || pc < lo[c]! || pc > hi[c]!) continue; const p = [0, 0, 0]; p[axis] = i; p[b] = j; p[c] = k; q += data[12 * ((p[2]! * Y + p[1]!) * X + p[0]!) + axis]!; } return (q * step * step) / (N * N);
}
/** Vortex cores on a cross-plane: strongest swirl first. Circulation in units of V times S. */
export function cores(s: VolumeStats, N: number, xCell: number, most = 6): { y: number; z: number; circulation: number; radius: number }[] {
  const [X, Y, Z] = s.region.size, i = Math.floor((xCell - s.region.min[0]) / s.region.step), g = new Float64Array(9), q = new Float32Array(Y * Z), w = new Float32Array(Y * Z); if (i < 1 || i >= X - 1) return [];
  for (let z = 0; z < Z; z++) for (let y = 0; y < Y; y++) { gradient(s, N, i, y, z, g); q[z * Y + y] = -(g[5]! * g[7]!) - (g[4]! ** 2 + g[8]! ** 2) / 2; w[z * Y + y] = g[7]! - g[5]!; }
  const used = new Uint8Array(Y * Z), out: { y: number; z: number; circulation: number; radius: number }[] = [], dA = (s.region.step / N) ** 2; let top = 0; for (const v of q) top = Math.max(top, v);
  while (out.length < most) { let b = -1, v = Math.max(1, 0.05 * top); q.forEach((x, k) => { if (!used[k] && x > v) { v = x; b = k; } }); if (b < 0) break; const todo = [b], sign = Math.sign(w[b]!); used[b] = 1; let G = 0, n = 0, cy = 0, cz = 0, wt = 0;
    while (todo.length) { const k = todo.pop()!, y = k % Y, z = Math.floor(k / Y); G += w[k]! * dA; n++; cy += y * q[k]!; cz += z * q[k]!; wt += q[k]!; for (const [m, ok] of [[k - 1, y > 0], [k + 1, y < Y - 1], [k - Y, z > 0], [k + Y, z < Z - 1]] as [number, boolean][]) if (ok && !used[m] && q[m]! > 0.1 * v && Math.sign(w[m]!) === sign) { used[m] = 1; todo.push(m); } }
    if (n > 3) out.push({ y: s.region.min[1] + (cy / wt + 0.5) * s.region.step, z: s.region.min[2] + (cz / wt + 0.5) * s.region.step, circulation: G, radius: Math.sqrt((n * dA) / Math.PI) }); } return out.sort((a, b) => Math.abs(b.circulation) - Math.abs(a.circulation));
}
