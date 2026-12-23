import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/analysis/calculator';
import { difference, obstacles } from '../../src/analysis/compare';
import type { RunMeta } from '../../src/analysis/run';
import { grid, insights, line, type Row, values, windAverage } from '../../src/analysis/sweep';
import { asTable, csv, glb, html, npy, vti } from '../../src/export/formats';

const text = (b: Uint8Array): string => new TextDecoder().decode(b);
describe('calculator', () => {
  it('follows the usual order of operations', () => { for (const [f, v] of [['2+3*4', 14], ['(2+3)*4', 20], ['2^3^2', 512], ['-2^2', -4], ['10/4/5', 0.5], ['sqrt(16)+max(1,7,3)', 11], ['sin(30)', 0.5], ['1e3*2', 2000], ['2*-3', -6]] as const) expect(calculate(f, {}), f).toBeCloseTo(v, 12); });
  it('knows quantities by name, however they are written', () => { expect(calculate('ClA / CdA', { 'cla': -3, cda: 1.5 })).toBe(-2); expect(calculate('l_d*2', { 'l-d': 4 })).toBe(8); });
  it('refuses anything else', () => { for (const f of ['', '2+', '(1', '1 2', 'foo', 'alert(1)', 'constructor', 'toString', 'constructor(1)', '1;2', 'cd.x']) expect(() => calculate(f, { cd: 1 }), f).toThrow(); });
});
const meta = (o: Partial<RunMeta> = {}, n: RunMeta['numbers'] = { cd: [0.5, 0.005] }): RunMeta => ({ mode: 'live', solver: '1.1', preset: 'Standard', N: 96, ground: 'moving', wallModel: true, wind: 0, size: [4, 2, 1], settled: true, kmh: 120, placement: { yaw: 0, pitch: 0, roll: 0, spinWheels: true }, user: {}, numbers: n, ...o }) as unknown as RunMeta;
describe('comparing runs', () => {
  it('gives a percentage only for matching, settled runs with a clear change', () => {
    const a = meta(); expect(difference(a, meta({}, { cd: [0.45, 0.005] }), 'cd')!.percent).toBeCloseTo(-10, 6); expect(difference(a, meta({}, { cd: [0.503, 0.005] }), 'cd')!.text).toBe('No clear difference');
    expect(difference(a, meta({ N: 64, preset: 'Preview' }, { cd: [0.3, 0.005] }), 'cd')!.percent).toBeNull(); expect(difference(a, meta({ settled: false }, { cd: [0.3, 0.005] }), 'cd')!.text).toBe('Not settled'); expect(difference(a, meta({}, { cd: [0.3] }), 'cd')!.percent).toBeNull(); expect(difference(a, meta(), 'cl')).toBeNull(); });
  it('names every setting that differs', () => { expect(obstacles(meta(), meta())).toEqual([]); expect(obstacles(meta(), meta({ ground: 'fixed', wallModel: false } as Partial<RunMeta>))).toHaveLength(2); });
});
const row = (x: number, n: Record<string, number>): Row => ({ x, settled: true, n: Object.fromEntries(Object.entries(n).map(([k, v]) => [k, [v]])) as Row['n'] });
describe('sweeps', () => {
  it('reads lists and ranges', () => { expect(values('0, 5,10')).toEqual([0, 5, 10]); expect(values('0 to 20 step 5')).toEqual([0, 5, 10, 15, 20]); expect(values('4 to -4 step 4')).toEqual([4, 0, -4]); expect(values('0 to 0.3 step 0.1')).toEqual([0, 0.1, 0.2, 0.3]); expect(values('a, b')).toEqual([]); expect(values('0 to 1 step 0')).toEqual([]); expect(values('0 to 1e9 step 1')).toEqual([]); });
  it('makes every pair of two settings', () => { expect(grid([1, 2, 3], [4, 5])).toHaveLength(6); expect(grid([1, 2], null)[0]).toEqual({ x: 1, run: null }); });
  it('finds the lift slope, best L/D and stall of a known wing', () => { const r = [0, 4, 8, 12, 16].map((x) => { const cl = x <= 12 ? 0.2 + 0.1 * x : 1.1, cd = 0.02 + 0.05 * cl * cl; return row(x, { cl, cd, 'l-d': cl / cd, drag: cd * 100 }); }), by = Object.fromEntries(insights('pitch', r, null).map((i) => [i.name, i.value])); expect(line([[0, 1], [2, 5]])).toEqual({ slope: 2, at0: 1 }); expect(by['Lift slope']).toBe('0.100 per degree'); expect(by['Stall starts near']).toBe('12°'); expect(by['Best L/D']).toContain('at 4°'); });
  it('averages drag over wind directions, and not beyond the angles that were run', () => { const flat = [0, 5, 10].map((x) => row(x, { cda: 0.6 })), V = 33.3, W = 3; expect(windAverage(flat, V, W)).toBeCloseTo(0.6 * (1 + (W * W) / (V * V)), 6); expect(windAverage([0, 2].map((x) => row(x, { cda: 0.6 })), V, W)).toBeNull(); });
});
describe('export formats', () => {
  it('quotes text and defuses formulas', () => { const t = text(csv(['a', 'b'], [['=1+1', -2], ['x,"y"', NaN]], ['one\ntwo'])); expect(t).toBe('# one two\na,b\n\'=1+1,-2\n"x,""y""",\n'); expect(html('<script>&"')).not.toMatch(/[<>"]/); });
  it('pads npy headers to 64 bytes and checks the shape', () => { const b = npy(Float32Array.of(1, 2, 3, 4, 5, 6), [2, 3]), h = new DataView(b.buffer, b.byteOffset).getUint16(8, true); expect((10 + h) % 64).toBe(0); expect(text(b.subarray(10, 10 + h))).toContain('(2, 3)'); expect(() => npy(new Float32Array(5), [2, 3])).toThrow(); });
  it('writes a GLB of the length it declares', () => { const b = glb(Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0), Uint32Array.of(0, 1, 2), new Uint8Array(12), {}), d = new DataView(b.buffer, b.byteOffset); expect(d.getUint32(0, true)).toBe(0x46546c67); expect(d.getUint32(8, true)).toBe(b.length); });
  it('declares the array sizes of a VTI', () => { const b = text(vti([1, 1, 2], [0, 0, 0], 0.5, [{ name: 'p', comps: 1, data: Float32Array.of(1, 2) }, { name: 'q', comps: 1, data: Float32Array.of(3, 4) }])); expect(b).toContain('offset="0"'); expect(b).toContain('offset="16"'); });
  it('keeps lines with different points apart', () => { const t = asTable({ kind: 'lines', xLabel: 'x', lines: [{ name: 'a', x: [1], y: [2] }, { name: 'b', x: [3], y: [4] }] }, 'N')!; expect(t.rows).toEqual([['a', 1, 2], ['b', 3, 4]]); });
});
