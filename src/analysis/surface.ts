// Surface results (SPEC 7.3), one value per boundary cell.
import { metresOf, type RunData, type RunMeta, scales } from './run';
import type { Class } from './fields';
import { dominant, spectrum } from './signal';

export interface SurfaceDef { id: string; name: string; unit: 'q' | 'V' | '' | 'Pa' | 'q/m'; signed: boolean; cls: Class; formula: string; plain: string }
export const SURFACES: SurfaceDef[] = [
  { id: 'cp', name: 'Pressure on the surface', unit: 'q', signed: true, cls: 'Resolved', formula: 'mean (p - p0) / q', plain: 'Red areas are pushed by the air, blue areas are pulled.' },
  { id: 'cprms', name: 'Pressure fluctuation on the surface', unit: 'q', signed: false, cls: 'Resolved', formula: '√<p′p′> / q', plain: 'Where the surface is buffeted.' },
  { id: 'cpmin', name: 'Strongest suction', unit: 'q', signed: true, cls: 'Resolved', formula: 'min (p - p0) / q', plain: 'The lowest pressure seen at each point.' }, { id: 'cpmax', name: 'Highest pressure', unit: 'q', signed: true, cls: 'Resolved', formula: 'max (p - p0) / q', plain: 'The highest pressure seen at each point.' },
  { id: 'slip', name: 'Air speed next to the surface', unit: 'V', signed: false, cls: 'Indicative', formula: '|u - u_wall - normal part| in the first cell', plain: 'How fast air slides past.' },
  { id: 'cf', name: 'Skin friction', unit: 'q', signed: false, cls: 'Modelled', formula: 'τ / q', plain: 'How hard the air rubs along the surface.' }, { id: 'yplus', name: 'y+', unit: '', signed: false, cls: 'Modelled', formula: '½ cell · u_τ / ν', plain: 'Whether the first cell is a good distance from the wall for the friction model. 30 to 300 is best.' },
  { id: 'reversed', name: 'Reversed flow', unit: '', signed: false, cls: 'Indicative', formula: '1 where friction points upstream', plain: 'Where the air next to the surface runs backwards, a sign of separation.' }, { id: 'gradient', name: 'Pressure gradient along the flow', unit: 'q/m', signed: true, cls: 'Indicative', formula: '∂Cp/∂x along the surface', plain: 'Rising pressure slows the air and can make it separate.' },
];
const shearForce = (r: RunData, c: number): [number, number, number] => { const o = 12 * c, d = r.surface.data; return [d[o + 4]! - d[o + 8]!, d[o + 5]! - d[o + 9]!, d[o + 6]! - d[o + 10]!]; };
export function surfaceField(id: string, r: RunData): Float32Array {
  const { data: d, cells, normal: n } = r.surface, m = r.meta, out = new Float32Array(cells.length), nu = (m.U * m.N) / m.Re, [X, Y] = m.dims, where = id === 'gradient' ? new Map(Array.from(cells, (k, c) => [k, c])) : null;
  for (let c = 0; c < cells.length; c++) { const o = 12 * c; switch (id) {
    case 'cp': out[c] = d[o]!; break; case 'cprms': out[c] = Math.sqrt(Math.max(0, d[o + 1]! - d[o]! ** 2)); break; case 'cpmin': out[c] = d[o + 2]!; break; case 'cpmax': out[c] = d[o + 3]!; break; case 'slip': out[c] = d[o + 11]! / m.U; break;
    case 'cf': out[c] = d[o + 7]! / (0.5 * m.U ** 2); break; case 'yplus': out[c] = m.mode === 'precision' ? d[o + 11]! : (0.5 * Math.sqrt(Math.max(0, d[o + 7]!))) / nu; break;
    case 'reversed': { const f = shearForce(r, c), nx = n[3 * c]!; out[c] = Math.abs(nx) < 0.8 && f[0] < 0 ? 1 : 0; break; }
    case 'gradient': { let hi = -1, lo = -1; for (const s of [0, X, -X, X * Y, -X * Y]) { hi = hi < 0 ? where!.get(cells[c]! + 1 + s) ?? -1 : hi; lo = lo < 0 ? where!.get(cells[c]! - 1 + s) ?? -1 : lo; } const a = hi < 0 ? c : hi, b = lo < 0 ? c : lo; out[c] = a === b ? 0 : (d[12 * a]! - d[12 * b]!) / (((cells[a]! % X) - (cells[b]! % X)) * m.cell); break; }
    default: throw new Error(`Unknown surface field ${id}`); } } return out;
}
/** Values along a cut through the object: cells within one cell of the plane, split into upper and lower (or left and right). */
export function cut(r: RunData, f: ArrayLike<number>, axis: 0 | 1 | 2, at: number, along: 0 | 1 | 2 = axis === 0 ? 1 : 0): { side: string; x: number[]; y: number[] }[] {
  const up = ([0, 1, 2] as const).find((a) => a !== axis && a !== along)!, pts: [[number, number][], [number, number][]] = [[], []]; r.surface.cells.forEach((k, c) => { const p = metresOf(r.meta, k); if (Math.abs(p[axis] - at) > 0.75 * r.meta.cell) return; pts[r.surface.normal[3 * c + up]! >= 0 ? 0 : 1]!.push([p[along], f[c]!]); });
  const names = up === 2 ? ['Upper side', 'Lower side'] : up === 1 ? ['Left side', 'Right side'] : ['Rear side', 'Front side']; return pts.map((l, i) => { l.sort((a, b) => a[0] - b[0]); const x: number[] = [], y: number[] = []; for (let j = 0; j < l.length;) { let k = j, s = 0; while (k < l.length && l[k]![0] - l[j]![0] < 0.5 * r.meta.cell) s += l[k++]![1]; x.push(l[j]![0]); y.push(s / (k - j)); j = k; } return { side: names[i]!, x, y }; });
}
export interface Spot { name: string; at: [number, number, number]; value: number }
export function extremes(r: RunData): { stagnation: Spot; suction: Spot } { let a = 0, b = 0; const d = r.surface.data; for (let c = 1; c < r.surface.cells.length; c++) { if (d[12 * c]! > d[12 * a]!) a = c; if (d[12 * c]! < d[12 * b]!) b = c; } const s = (name: string, c: number): Spot => ({ name, at: metresOf(r.meta, r.surface.cells[c]!), value: d[12 * c]! }); return { stagnation: s('Stagnation point', a), suction: s('Strongest suction', b) }; }
/** Where friction along the centre line changes sign on the top side: from forward to backward, and back again. */
export function separation(r: RunData): { x: number; kind: 'separates' | 'reattaches' }[] {
  const n = Math.max(8, Math.ceil(r.meta.size[0] / r.meta.cell / 2)), s = new Float64Array(n), w = new Float64Array(n), mid = r.meta.size[1] / 2, band = Math.max(r.meta.cell, r.meta.size[1] * 0.1);
  r.surface.cells.forEach((k, c) => { if (r.surface.normal[3 * c + 2]! < 0.35) return; const p = metresOf(r.meta, k); if (Math.abs(p[1] - mid) > band) return; const b = Math.floor((p[0] / r.meta.size[0]) * n); if (b >= 0 && b < n) { s[b]! += shearForce(r, c)[0]; w[b]!++; } });
  const out: { x: number; kind: 'separates' | 'reattaches' }[] = []; let last = 0, run = 0, cand = 0; for (let i = 0; i < n; i++) { if (!w[i]) continue; const g = Math.sign(s[i]!); if (g !== last) { if (g === cand) run++; else { cand = g; run = 1; } if (run >= 2) { if (last) out.push({ x: ((i - 1) / n) * r.meta.size[0], kind: g < 0 ? 'separates' : 'reattaches' }); last = g; run = 0; } } else { cand = g; run = 0; } } return out;
}
/** Dominant pressure frequency at each tap, in Hz. NaN where nothing stands out. */
export function tapFrequencies(r: RunData): Float32Array { const { width: w, count: n, steps, data } = r.taps, out = new Float32Array(w).fill(NaN); if (n < 32) return out; const dt = (steps[1]! - steps[0]!) * scales(r.meta).dt, v = new Float64Array(n); for (let c = 0; c < w; c++) { for (let i = 0; i < n; i++) v[i] = data[i * w + c]!; out[c] = dominant(spectrum(v, dt))?.f ?? NaN; } return out; }
/** Mean pressure at the surface point nearest to a place given in metres on the object. */
export function tapAt(r: RunData, p: readonly number[]): { at: [number, number, number]; cp: number; distance: number } { let b = Infinity, c = 0; r.surface.cells.forEach((k, i) => { const q = metresOf(r.meta, k), d = (q[0] - p[0]!) ** 2 + (q[1] - p[1]!) ** 2 + (q[2] - p[2]!) ** 2; if (d < b) { b = d; c = i; } }); return { at: metresOf(r.meta, r.surface.cells[c]!), cp: r.surface.data[12 * c]!, distance: Math.sqrt(b) }; }
export const meanUnderside = (r: RunData, m: RunMeta = r.meta): number => { let s = 0, n = 0; r.surface.cells.forEach((k, c) => { if (r.surface.normal[3 * c + 2]! < -0.7 && metresOf(m, k)[2] < 0.5 * m.size[2]) { s += r.surface.data[12 * c]!; n++; } }); return n ? s / n : NaN; };
