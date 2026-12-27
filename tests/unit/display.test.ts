import { SphereGeometry } from 'three';
import { expect, it } from 'vitest';
import { finer, lighter, SHOW, simplify, weld } from '../../src/geometry/display';
import { arrange, defaults } from '../../src/geometry/place';
import { understand } from '../../src/import/understand';

it('draws a lighter copy that stays under the limit and within 0.15% of the length of the original', () => {
  const g = new SphereGeometry(1, 3000, 2000).translate(1, 1, 1), p = g.getAttribute('position').array as Float32Array, idx = Uint32Array.from(g.index!.array), n = idx.length / 3;
  const s = lighter(p, idx, new Uint16Array(n));
  expect(n).toBeGreaterThan(SHOW); expect(s.triPart.length).toBeLessThanOrEqual(SHOW); expect(s.triPart.length).toBeGreaterThan(1_000_000); console.log(`[measured] ${n} triangles drawn as ${s.triPart.length}`);
  let worst = 0; for (let t = 0; t < s.index.length; t += 3) { const c = [0, 1, 2].map((k) => (s.positions[3 * s.index[t]! + k]! + s.positions[3 * s.index[t + 1]! + k]! + s.positions[3 * s.index[t + 2]! + k]!) / 3 - 1); worst = Math.max(worst, Math.abs(Math.hypot(...c) - 1)); }
  expect(worst / 2).toBeLessThan(0.0015);
});

/** Points on a unit ball, each drawn as a small solid, as the app does for scans without faces. */
function scan(n: number) {
  const p = new Float32Array(3 * n); for (let i = 0; i < n; i++) { const z = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - z * z), a = i * 2.399963229728653; p.set([r * Math.cos(a), r * Math.sin(a), z], 3 * i); }
  const m = { parts: [{ name: 'Scan', positions: p, index: null, points: true }], unit: 1, up: 'z' as const, format: 'ply', via: 'three' as const, notes: [] };
  return arrange(m, defaults(understand(m, 'scan.ply')));
}
it('draws a scan of 6 million points, 48 million triangles, within the limit', () => {
  const a = scan(6_000_000), t = performance.now(), s = lighter(a.positions, a.index, a.triPart), ms = performance.now() - t, t2 = performance.now(), again = lighter(a.positions, a.index, a.triPart, SHOW, s.cells);
  console.log(`[measured] ${a.triPart.length} triangles drawn as ${s.triPart.length} on ${s.cells} cells in ${(ms / 1000).toFixed(1)} s, again in ${((performance.now() - t2) / 1000).toFixed(1)} s`);
  expect(a.triPart.length).toBe(48_000_000); expect(s.triPart.length).toBeLessThanOrEqual(2 * SHOW); expect(s.triPart.length).toBeGreaterThan(500_000); expect(again.cells).toBe(s.cells); expect(again.triPart.length).toBe(s.triPart.length);
}, 120_000);

it('drops repeated triangles but keeps neighbours, and gives up as soon as the limit is passed', () => {
  const p = Float32Array.from([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), i = Uint32Array.from([0, 1, 2, 2, 0, 1, 0, 2, 1, 0, 2, 3, 1, 1, 2]), part = Uint16Array.from([4, 5, 6, 7, 8]);
  const s = simplify(p, i, part, 10, 10)!; expect([...s.index]).toEqual([0, 1, 2, 0, 2, 3]); expect([...s.triPart]).toEqual([4, 7]); expect([...s.positions]).toEqual([...p]);
  expect(simplify(p, i, part, 10, 1)).toBeNull();
});

it('stores the shared corners of an STL once without moving anything', () => {
  const g = new SphereGeometry(1, 1200, 800).toNonIndexed(), p = g.getAttribute('position').array as Float32Array, i = Uint32Array.from({ length: p.length / 3 }, (_, k) => k), t = performance.now(), w = weld(p, i);
  console.log(`[measured] ${p.length / 3} corners stored as ${w.positions.length / 3} in ${Math.round(performance.now() - t)} ms`);
  expect(w.positions.length).toBeLessThan(p.length / 5); expect(w.index.length).toBe(i.length);
  let moved = 0; for (let k = 0; k < i.length; k++) for (let a = 0; a < 3; a++) if (w.positions[3 * w.index[k]! + a] !== p[3 * k + a]) moved++; expect(moved).toBe(0);
});

it('climbs back to a finer grid after a coarser one was needed', () => { expect(finer(980)).toBe(1400); expect(finer(2000)).toBe(2000); });
