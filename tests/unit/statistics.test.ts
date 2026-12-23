import { BoxGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { coefficient, estimate, kgf, newtons } from '../../src/analysis/statistics';
import { splitPieces } from '../../src/import/pieces';

const series = (T: number, f: (t: number) => number) => { const t = Array.from({ length: T * 100 }, (_, i) => (i + 1) / 100); return [t, t.map(f)] as const; };
describe('statistics', () => {
  it('drops the first 4 S and settles on a steady signal', () => {
    const e = estimate(...series(12, (t) => (t <= 4 ? 5 : 0.4)));
    expect(e).toMatchObject({ blocks: 8, converged: true }); expect(e.mean).toBeCloseTo(0.4, 9); expect(e.error).toBeLessThan(1e-9);
  });
  it('matches a hand-computed interval', () => {
    // Blocks alternate 0.39 and 0.41 over 8 blocks: sd 0.01069, t(7) 2.365.
    const e = estimate(...series(12, (t) => (Math.ceil(t - 1e-9) % 2 ? 0.39 : 0.41)));
    expect(e.mean).toBeCloseTo(0.4, 6); expect(e.error).toBeCloseTo((2.365 * 0.010690) / Math.sqrt(8), 5);
  });
  it('refuses to call drift, noise or a short run converged', () => {
    expect(estimate(...series(12, (t) => 0.3 + 0.02 * t)).converged).toBe(false);
    expect(estimate(...series(6, () => 0.4)).converged).toBe(false);
    expect(estimate(...series(3, () => 0.4))).toMatchObject({ blocks: 0, converged: false });
    expect(estimate(...series(12, (t) => 0.001 * (Math.ceil(t - 1e-9) % 2)), 0.01).converged).toBe(true);
  });
  it('turns coefficients into forces', () => {
    const r = { speed: 100 / 3.6, area: 2, density: 1.225 };
    expect(newtons(0.3, r)).toBeCloseTo(0.5 * 1.225 * (100 / 3.6) ** 2 * 0.6, 9); expect(kgf(9.80665)).toBe(1); expect(coefficient(0.5, 0.1, 100)).toBeCloseTo(1, 9);
  });
  it('splits one mesh into its loose pieces', () => {
    const a = new BoxGeometry(2, 1, 1).toNonIndexed().getAttribute('position').array, b = new BoxGeometry(1, 1, 1).translate(5, 0, 0).toNonIndexed().getAttribute('position').array;
    const m = splitPieces({ parts: [{ name: 'Car', positions: Float32Array.from([...a, ...b]), index: null }], unit: 1, up: 'z', format: 'stl', via: 'three', notes: [] });
    expect(m.parts.map((p) => [p.name, p.index!.length / 3])).toEqual([['Car 1', 12], ['Car 2', 12]]);
  });
});
