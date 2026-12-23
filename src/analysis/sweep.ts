// Many runs that differ in one or two settings (SPEC 7.7), and what they say together (SPEC 7.2).
import type { RunMeta } from './run';

export type Variable = 'speed' | 'yaw' | 'pitch' | 'roll' | 'clearance' | 'part' | 'air' | 'grid' | 'file';
export const VARIABLES: { id: Variable; name: string; unit: string; digits: number }[] = [
  { id: 'speed', name: 'Speed', unit: 'km/h', digits: 0 }, { id: 'yaw', name: 'Wind angle', unit: '°', digits: 1 }, { id: 'pitch', name: 'Nose up / angle of attack', unit: '°', digits: 1 }, { id: 'roll', name: 'Roll', unit: '°', digits: 1 }, { id: 'clearance', name: 'Ride height', unit: 'mm', digits: 0 },
  { id: 'part', name: 'Angle of one part', unit: '°', digits: 1 }, { id: 'air', name: 'Surface air', unit: '', digits: 0 }, { id: 'grid', name: 'Grid', unit: '', digits: 0 }, { id: 'file', name: 'Model', unit: '', digits: 0 },
];
export interface Point { x: number; y?: number; run: string | null; failed?: boolean }
export interface Sweep { id: string; name: string; created: string; modelHash: string; a: { variable: Variable; values: number[]; labels?: string[]; part?: number }; b: { variable: Variable; values: number[]; labels?: string[]; part?: number } | null; points: Point[]; /** Settings shared by every point. */ base: unknown; done: boolean }
export const grid = (a: number[], b: number[] | null): Point[] => (b ?? [undefined]).flatMap((y) => a.map((x) => ({ x, ...(y === undefined ? {} : { y }), run: null })));
/** Reads "0, 5, 10" or "0 to 20 step 5". */
export function values(text: string): number[] {
  const m = /^\s*(-?[\d.]+)\s*(?:to|:)\s*(-?[\d.]+)\s*(?:step|:|by)\s*([\d.]+)\s*$/i.exec(text); if (m) { const [a, b, s] = m.slice(1).map(Number) as [number, number, number]; if (!(s > 0)) return []; const n = Math.floor(Math.abs(b - a) / s + 1e-6); return n > 200 ? [] : Array.from({ length: n + 1 }, (_, i) => +(a + Math.sign(b - a || 1) * i * s).toFixed(6)); }
  const v = text.split(/[,;\s]+/).filter(Boolean).map(Number); return v.length && v.every(Number.isFinite) ? [...new Set(v)] : [];
}
export interface Row { x: number; n: RunMeta['numbers']; settled: boolean }
const get = (r: Row, id: string): number => r.n[id]?.[0] ?? NaN;
export interface Insight { name: string; value: string; plain: string; rough: boolean }
/** Straight line through points: slope and the value at x = 0. */
export function line(p: [number, number][]): { slope: number; at0: number } { const n = p.length, mx = p.reduce((a, q) => a + q[0], 0) / n, my = p.reduce((a, q) => a + q[1], 0) / n, s = p.reduce((a, q) => a + (q[0] - mx) * (q[1] - my), 0) / p.reduce((a, q) => a + (q[0] - mx) ** 2, 0); return { slope: s, at0: my - s * mx }; }
/** Drag averaged over the wind angles a vehicle meets at speed V in a side wind W from any direction. */
export function windAverage(rows: Row[], V: number, W = 11 / 3.6): number | null {
  const p = rows.map((r) => [Math.abs(r.x), get(r, 'cda')] as [number, number]).filter((q) => Number.isFinite(q[1])).sort((a, b) => a[0] - b[0]); if (p.length < 2 || p[0]![0] > 1) return null; let s = 0; const n = 72;
  for (let i = 0; i < n; i++) { const t = (2 * Math.PI * i) / n, u = V + W * Math.cos(t), v = W * Math.sin(t), yaw = Math.abs((Math.atan2(v, u) * 180) / Math.PI); if (yaw > p[p.length - 1]![0]) return null; let k = 0; while (k + 2 < p.length && p[k + 1]![0] < yaw) k++; const [a, b] = [p[k]!, p[k + 1]!]; s += (a[1] + ((b[1] - a[1]) * (yaw - a[0])) / (b[0] - a[0])) * (u * u + v * v); } return s / n / (V * V);
}
/** What a sweep over one setting shows. Only statements the points support are returned. */
export function insights(v: Variable, rows: Row[], m: RunMeta | null): Insight[] {
  const r = [...rows].sort((a, b) => a.x - b.x), o: Insight[] = [], add = (name: string, value: string, plain: string, rough = true) => o.push({ name, value, plain, rough }); if (r.length < 3) return o;
  if (v === 'pitch') {
    const ld = r.map((q) => [q.x, get(q, 'l-d')] as const).filter((q) => Number.isFinite(q[1])), best = ld.reduce((a, b) => (b[1] > a[1] ? b : a), ld[0]!); if (best && best[1] > 0) add('Best L/D', `${best[1].toFixed(1)} at ${best[0]}°`, 'The angle that gives the most lift for each unit of drag.');
    const cl = r.map((q) => get(q, 'cl')), top = cl.indexOf(Math.max(...cl)); if (top > 0 && top < r.length - 1) add('Stall starts near', `${r[top]!.x}°`, 'Past this angle, lift falls instead of rising.');
    const lin = r.filter((_, i) => i <= Math.max(2, top)).map((q) => [q.x, get(q, 'cl')] as [number, number]).filter((q) => Number.isFinite(q[1])), cm = r.filter((q) => Number.isFinite(get(q, 'cm'))).slice(0, Math.max(3, top + 1)); if (lin.length > 2) add('Lift slope', `${line(lin).slope.toFixed(3)} per degree`, 'How quickly lift grows with angle.');
    if (cm.length > 2 && m) { const s = line(cm.map((q) => [get(q, 'cl'), get(q, 'cm')])).slope, L = m.user.length ?? Math.max(...m.size); if (Number.isFinite(s)) add('Neutral point', `${(m.size[0] / 2 + s * L).toPrecision(3)} m from the front`, 'If the centre of gravity is ahead of this point, it steadies itself in pitch.'); }
  }
  if (v === 'yaw' && m) { const w = windAverage(r, m.kmh / 3.6); if (w) add('Drag area in average wind', `${w.toPrecision(3)} m²`, 'Drag averaged over an 11 km/h wind from every direction.'); }
  if (v === 'grid') { const a = r[r.length - 1]!, b = r[r.length - 2]!; add('Change at the last step', `${(Math.abs(get(a, 'cd') / get(b, 'cd') - 1) * 100).toFixed(1)}%`, 'How much drag still moves when the grid gets finer.', false); }
  const d = r.map((q) => [q.x, get(q, 'drag')] as const).filter((q) => Number.isFinite(q[1])); if (v !== 'speed' && v !== 'grid' && d.length > 2) { const err = (z: number) => r.find((q) => q.x === z)!.n.drag?.[1] ?? 0, lo = d.reduce((a, b) => (b[1] < a[1] ? b : a)), near = d.some((q) => q !== lo && q[1] - lo[1] <= Math.hypot(err(q[0]), err(lo[0]))), u = VARIABLES.find((q) => q.id === v)!.unit; if (v !== 'file' && v !== 'air') add('Lowest drag', `${lo[1].toPrecision(3)} N at ${lo[0]}${u === '°' ? u : ` ${u}`}`, near ? 'Another setting is within the ± of this one, so the order is not certain.' : 'The setting with the least drag among those run.', false); } return o;
}
