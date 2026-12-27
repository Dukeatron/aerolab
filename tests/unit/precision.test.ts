import { describe, expect, it } from 'vitest';
import { writeCase } from '../../precision/case';
import { judge, meshReport, steady } from '../../precision/judge';
import { RAW_COLUMNS, readSkin, skinForce, toRun, wheelsInMetres } from '../../precision/result';
import { Context, CATALOGUE } from '../../src/analysis/catalogue';
import type { RunMeta } from '../../src/analysis/run';
import { SAMPLES } from '../../src/app/samples';
import { arrange, defaults, voxelizeArranged } from '../../src/geometry/place';
import { closed, type Mesh, wrap } from '../../src/geometry/wrap';
import { understand } from '../../src/import/understand';
import { describe as about, NO_USER } from '../../src/record/collect';
import { planRun } from '../../src/solver/plan';
import { BSTRIDE, EMPTY } from '../../src/solver/types';

const box = (a: number[], b: number[]): Mesh => { const p: number[] = []; for (let i = 0; i < 8; i++) p.push(i & 1 ? b[0]! : a[0]!, i & 2 ? b[1]! : a[1]!, i & 4 ? b[2]! : a[2]!); return { positions: Float32Array.from(p), index: Uint32Array.from([0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5]) }; };
const volume = (m: Mesh): number => { let v = 0; const P = (i: number, a: number) => m.positions[3 * i + a]!; for (let t = 0; t < m.index.length; t += 3) { const [a, b, c] = [m.index[t]!, m.index[t + 1]!, m.index[t + 2]!]; v += (P(a, 0) * (P(b, 1) * P(c, 2) - P(b, 2) * P(c, 1)) - P(a, 1) * (P(b, 0) * P(c, 2) - P(b, 2) * P(c, 0)) + P(a, 2) * (P(b, 0) * P(c, 1) - P(b, 1) * P(c, 0))) / 6; } return v; };
describe('surfaces for Precision mode', () => {
  it('keeps a closed surface, turns it the right way out, and refuses holes', () => {
    const b = box([0, 0, 0], [1, 2, 3]); expect(volume(closed(b, 3)!)).toBeCloseTo(6, 5); const inside = { ...b, index: b.index.slice().reverse() }; expect(volume(closed(inside, 3)!)).toBeCloseTo(6, 5);
    expect(closed({ ...b, index: b.index.slice(3) }, 3)).toBeNull(); expect(closed({ ...b, index: Uint32Array.from([...b.index, 0, 1, 7]) }, 3)).toBeNull(); expect(closed({ positions: new Float32Array(), index: new Uint32Array() }, 1)).toBeNull();
    const soup = Float32Array.from([...b.index].flatMap((i) => [b.positions[3 * i]!, b.positions[3 * i + 1]!, b.positions[3 * i + 2]!])); expect(closed({ positions: soup, index: Uint32Array.from({ length: 36 }, (_, i) => i) }, 3)!.positions.length).toBe(24);
  });
  it('wraps solid cells in a closed skin of the right size, also where cells only touch at an edge or a corner', () => {
    const X = 20, flags = new Uint8Array(X ** 3), at = (x: number, y: number, z: number) => (z * X + y) * X + x; for (let z = 5; z < 15; z++) for (let y = 5; y < 15; y++) for (let x = 5; x < 15; x++) flags[at(x, y, z)] = 1; const m = wrap(flags, [X, X, X], 0.1, [5, 5, 5]); expect(closed(m, 1)).not.toBeNull(); expect(volume(m)).toBeGreaterThan(0.85); expect(volume(m)).toBeLessThan(1.001);
    flags[at(15, 15, 10)] = 1; flags[at(4, 4, 4)] = 1; flags[at(16, 16, 11)] = 1; expect(closed(wrap(flags, [X, X, X], 0.1, [5, 5, 5]), 1)).not.toBeNull();
    let seed = 7; const noise = Uint8Array.from({ length: X ** 3 }, () => { seed = (seed * 16807) % 2147483647; return seed % 3 === 0 ? 1 : 0; }); expect(closed(wrap(noise, [X, X, X], 1, [0, 0, 0]), X)).not.toBeNull();
  });
});
describe('case and verdict', () => {
  const c = writeCase({ parts: [box([0, 0, 0], [1, 0.4, 0.3])], size: [1, 0.4, 0.3], clearance: 0.05, ground: 'moving', V: 40, nu: 1.5e-5, rho: 1.2, area: 0.12, wheels: [], fine: 128, iterations: 1000, procs: 4, about: [0.5, 0.2, 0] });
  it('writes only plain numbers and its own names', () => { for (const [f, t] of Object.entries(c.files)) { expect(f).toMatch(/^[\w./]+$/); expect(typeof t === 'string' ? t : [...t].join(''), f).not.toMatch(/NaN|undefined|Infinity|#calc|codeStream|coded/); } });
  it('puts the first cell where wall functions work', () => { const u = 40 * Math.sqrt(0.0135 / (40 / 1.5e-5) ** (1 / 7)); expect((0.5 * c.first * u) / 1.5e-5).toBeGreaterThan(30); expect((0.5 * c.first * u) / 1.5e-5).toBeLessThan(100); });
  it('gives Checked only when every condition holds', () => {
    const ok = meshReport('    cells:            1234\nMesh OK.\n'), flat = Array.from({ length: 600 }, () => 0.3); expect(ok.cells).toBe(1234); expect(judge(ok, flat, 70, true).ok).toBe(true); expect(judge(ok, flat, 70, false).ok).toBe(false); expect(judge(ok, flat, 20, true).ok).toBe(false); expect(judge(ok, flat, NaN, true).ok).toBe(false); expect(judge(ok, flat.slice(0, 400), 70, true).ok).toBe(false);
    expect(judge(ok, Array.from({ length: 600 }, (_, i) => 0.3 + i * 1e-4), 70, true).ok).toBe(false); expect(judge(meshReport(' ***Number of negative volume cells: 3\n'), flat, 70, true).ok).toBe(false); expect(steady(flat).drift).toBe(0);
  });
});
it('hands wheels over in metres, where the wheels really are', () => {
  const m = SAMPLES.Car(), p = defaults(understand(m, 'car')), a = arrange(m, p), g = voxelizeArranged(a, p, 48, 0.1, 30), w = wheelsInMetres(g.wheels, g.shift, g.model.cell); expect(w).toHaveLength(4);
  for (const q of w) { const b = a.boxes.find((x) => a.slot.get(x.part) === q.part) ?? a.boxes[q.part]!; for (let k = 0; k < 3; k++) expect(q.center[k]).toBeCloseTo((b.min[k]! + b.max[k]!) / 2, 3); expect(q.radius).toBeCloseTo((b.max[2]! - b.min[2]!) / 2, 2); }
});
describe('results in the shared run format', () => {
  const model = SAMPLES.Ball(), p = { ...defaults(understand(model, 'x')), type: 'free' as const, ground: 'none' as const, wheels: [], spinWheels: false }, a = arrange(model, p), S = Math.max(...a.size), V = 30, rho = 1.2, plan = planRun(S, V * 3.6, 48, 'none', 'auto', 1.5e-5), g = voxelizeArranged(a, p, 48, plan.U, V), cells: number[] = []; for (let o = 0; o < g.model.boundary.length; o += BSTRIDE) if (g.model.boundary[o] !== EMPTY) cells.push(g.model.boundary[o]!);
  const meta = about({ id: 'x', name: 'x', preset: 'Precision', airflow: 'turbulent', kmh: V * 3.6, density: rho, viscosity: 1.5e-5, modelHash: 'x', level: 'Light', attempt: '', wind: 0, check: '', user: NO_USER }, { model: g.model, settings: { ...plan, wallModel: true }, steps: 0 }, g, p, a) as RunMeta; meta.mode = 'precision';
  // Every triangle of the model is a face; pressure falls along x and friction pulls along x, so the exact force is known.
  const F: number[] = []; for (let t = 0; t < a.index.length; t += 3) { const q = [0, 1, 2].map((k) => [0, 1, 2].map((d) => a.positions[3 * a.index[t + k]! + d]!)), u = q[1]!.map((v, d) => v - q[0]![d]!), w = q[2]!.map((v, d) => v - q[0]![d]!), c = [0, 1, 2].map((d) => (q[0]![d]! + q[1]![d]! + q[2]![d]!) / 3); F.push(...c, (u[1]! * w[2]! - u[2]! * w[1]!) / 2, (u[2]! * w[0]! - u[0]! * w[2]!) / 2, (u[0]! * w[1]! - u[1]! * w[0]!) / 2, 200 - (300 * c[0]!) / S, 1.5, 0, 0, 60); }
  const skin = Float32Array.from(F), force = skinForce(skin, rho), n = 800, rows = new Float64Array(n * RAW_COLUMNS); for (let i = 0; i < n; i++) rows.set([i + 1, ...force, ...force, 0, 0, 0], i * RAW_COLUMNS);
  const points = g.model.dims.map((d) => d / 2) as [number, number, number], air = new Float32Array(6 * points[0] * points[1] * points[2]); for (let i = 0; i < air.length; i += 6) air.set([V, 0, 0, 0, 0.5, 0.01], i);
  const r = toRun(meta, { force: rows, moment: rows, parts: a.names.map(() => ({ force: rows, moment: rows })), skin, grid: air, points }, { flags: g.model.flags, cells: Uint32Array.from(cells), part: new Uint16Array(cells.length) }), x = new Context(r), value = (id: string) => CATALOGUE.find((e) => e.id === id)!.value(x);
  it('gives back the same newtons from the history and from the surface', () => { const d = value('drag'); expect(d.kind === 'number' && d.value / force[0]).toBeCloseTo(1, 4); let s = 0; for (let c = 0; c < cells.length; c++) s += r.surface.data[12 * c + 4]!; const N = s * ((0.5 * rho * V * V * meta.cell ** 2) / (0.5 * meta.U ** 2)); expect(N / force[0]).toBeCloseTo(1, 3); });
  it('keeps still air still and offers nothing made up about time', () => { expect(r.half.data[0]).toBeCloseTo(1, 5); expect(r.half.data[3]).toBe(0); for (const id of ['drag-min', 'drag-spectrum', 'shedding', 'drag-time']) expect(value(id).kind, id).toBe('none'); });
  it('reads faces out of a results file', () => { const f = readSkin('# vtk\nPOINTS 4 float\n0 0 0 1 0 0\n1 1 0 0 1 0\n\nPOLYGONS 1 5\n4 0 1 2 3\n\nCELL_DATA 1\nFIELD FieldData 3\np 1 1 float\n5\nwallShearStress 3 1 float\n-2 0 0\nyPlus 1 1 float\n44\n'); expect([...f].map((v) => v + 0)).toEqual([0.5, 0.5, 0, 0, 0, -1, 5, 2, 0, 0, 44]); });
});
