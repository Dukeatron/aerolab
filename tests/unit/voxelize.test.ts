import { BoxGeometry, type BufferGeometry, PlaneGeometry, SphereGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { sphere } from '../../src/geometry/analytic';
import { voxelize, type VoxelInput } from '../../src/geometry/voxelize';
import { BSTRIDE, EMPTY } from '../../src/solver/types';

const D: [number, number, number] = [60, 40, 40];
function soup(list: [BufferGeometry, number, number, number][], extra: Partial<VoxelInput> = {}): VoxelInput {
  const pos: number[] = [], idx: number[] = [], part: number[] = [];
  list.forEach(([g, x, y, z], p) => {
    const a = g.getAttribute('position'), base = pos.length / 3;
    for (let i = 0; i < a.count; i++) pos.push(a.getX(i) + x, a.getY(i) + y, a.getZ(i) + z);
    for (let i = 0; i < g.index!.count; i++) idx.push(g.index!.getX(i) + base);
    for (let i = 0; i < g.index!.count / 3; i++) part.push(p);
  });
  return { positions: Float32Array.from(pos), index: Uint32Array.from(idx), triPart: Uint16Array.from(part), partNames: list.map((_, i) => `p${i}`), dims: D, N: 20, cell: 1, seal: 0, ...extra };
}
const solid = (f: Uint8Array, x: number, y: number, z: number): boolean => f[(z * D[1] + y) * D[0] + x] === 1;

describe('voxelizer', () => {
  it('matches the centre-inside rule and the wall distances of the reference sphere', () => {
    const N = 14, ref = sphere(N), r = voxelize({ ...soup([[new SphereGeometry(N / 2, 256, 128), 4 * N, 3 * N, 3 * N]]), dims: ref.dims, N });
    let differ = 0, count = 0;
    for (let k = 0; k < ref.flags.length; k++) { if (ref.flags[k] === 1) count++; if ((ref.flags[k] === 1) !== (r.model.flags[k] === 1)) differ++; }
    console.log(`[measured] sphere: ${count} solid cells, ${differ} differ; frontal ${ref.frontalCells} and ${r.model.frontalCells}`);
    expect(differ).toBeLessThanOrEqual(count * 0.005);
    const qs = (b: Uint32Array) => { const m = new Map<string, number>(); for (let o = 0; o < b.length; o += BSTRIDE) if (b[o] !== EMPTY) for (let i = 1; i < 19; i++) if (b[o + 1]! & (1 << i)) m.set(`${b[o]},${i}`, ((b[o + 6 + ((i - 1) >> 1)]! >>> (((i - 1) & 1) * 16)) & 0xffff) / 65535); return m; };
    const a = qs(ref.boundary), b = qs(r.model.boundary); let worst = 0, shared = 0;
    for (const [k, q] of a) { const p = b.get(k); if (p !== undefined) { shared++; worst = Math.max(worst, Math.abs(p - q)); } }
    console.log(`[measured] wall distances: ${shared} of ${a.size} links shared, worst difference ${worst.toFixed(4)}`);
    expect(shared).toBeGreaterThan(a.size * 0.98); expect(worst).toBeLessThan(0.02);
  });
  it('keeps a zero-thickness sheet exactly one cell thick, wherever it falls in the grid', () => {
    for (const x of [30, 30.25, 30.5, 30.9]) {
      const g = new PlaneGeometry(16, 16); g.rotateY(Math.PI / 2);
      const f = voxelize(soup([[g, x, 20, 20]])).model.flags;
      let thick = 0; for (let i = 0; i < D[0]; i++) if (solid(f, i, 20, 20)) thick++;
      expect(thick, `sheet at ${x}`).toBe(1);
    }
  });
  it('fills nested shells and overlapping boxes, with flipped or missing normals', () => {
    const outer = new BoxGeometry(16, 16, 16), inner = new BoxGeometry(8, 8, 8), idx = outer.index!;
    for (let i = 0; i < idx.count; i += 6) { const t = idx.getX(i); idx.setX(i, idx.getX(i + 1)); idx.setX(i + 1, t); }
    const r = voxelize(soup([[outer, 30, 20, 20], [inner, 30, 20, 20], [new BoxGeometry(10, 10, 10), 40, 20, 20]]));
    expect(solid(r.model.flags, 30, 20, 20)).toBe(true);
    expect(r.solidCells).toBe(16 ** 3 + 7 * 10 * 10);
    expect(r.model.frontalCells).toBe(256);
  });
  it('leaves an open shell hollow, and sealing closes a narrow gap but not a wide one', () => {
    const open = (gap: number) => {                       // a box whose upstream face has a slot
      const g = new BoxGeometry(16, 16, 16), keep: number[] = [], pos = g.getAttribute('position');
      for (let t = 0; t < g.index!.count; t += 3) { const v = [0, 1, 2].map((c) => g.index!.getX(t + c)); if (!v.every((i) => pos.getX(i) < 0)) keep.push(...v); }
      g.setIndex(keep);
      const h = (16 - gap) / 2, a = new PlaneGeometry(16, h), b = new PlaneGeometry(16, h);
      for (const p of [a, b]) p.rotateY(Math.PI / 2);
      return soup([[g, 30, 20, 20], [a, 22, 20 + 8 - h / 2, 20], [b, 22, 20 - 8 + h / 2, 20]]);
    };
    const mid = (gap: number, seal: number) => solid(voxelize({ ...open(gap), seal }).model.flags, 30, 20, 20);
    expect(mid(2, 0)).toBe(false); expect(mid(2, 1)).toBe(true); expect(mid(10, 1)).toBe(false);
    expect(voxelize({ ...open(2), seal: 1 }).sealed.length).toBeGreaterThan(0);
  });
});

describe('pockets', () => {
  it('fills a one-cell dead end but keeps a through-hole open', async () => {
    const { voxelize } = await import('../../src/geometry/voxelize'), { BoxGeometry } = await import('three');
    // Two blocks and a lid leave a one-cell shaft at (10, 10); the open version has no floor or lid.
    const solid = (boxes: number[][]) => { const p: number[] = []; for (const [x0, y0, z0, x1, y1, z1] of boxes as [number, number, number, number, number, number][]) p.push(...new BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).toNonIndexed().getAttribute('position').array); const positions = Float32Array.from(p), n = p.length / 9; return voxelize({ positions, index: Uint32Array.from({ length: n * 3 }, (_, i) => i), triPart: new Uint16Array(n), partNames: ['a'], dims: [24, 20, 20], N: 8, cell: 1, seal: 0 }); };
    const ring = [[6, 6, 6, 10, 14, 14], [11, 6, 6, 15, 14, 14], [10, 6, 6, 11, 10, 14], [10, 11, 6, 11, 14, 14]], at = (z: number) => (z * 20 + 10) * 24 + 10;
    const open = solid(ring), shut = solid([...ring, [6, 6, 4, 15, 14, 6]]);
    expect(open.model.flags[at(10)]).toBe(2); expect(shut.model.flags[at(10)]).toBe(1); for (let z = 6; z < 14; z++) expect(shut.model.flags[at(z)]).toBe(1); expect([...shut.sealed]).toEqual([at(13)]); // the flood fill already closed the rest
  });
});
