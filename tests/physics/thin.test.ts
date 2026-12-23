import { BoxGeometry } from 'three';
import { expect, it } from 'vitest';
import { ahmed, sphere } from '../../src/geometry/analytic';
import { voxelize } from '../../src/geometry/voxelize';
import { BSTRIDE, EMPTY, type VoxelModel } from '../../src/solver/types';
import { runCase } from './gpu';

const thin = (m: VoxelModel): number => { let n = 0; for (let o = 0; o < m.boundary.length; o += BSTRIDE) if (m.boundary[o] !== EMPTY && m.boundary[o + 18]) n++; return n; };
it('leaves the oracle shapes on the reference wall model', () => { expect([sphere(10), sphere(14), ahmed(24), ahmed(32), ahmed(48), ahmed(96)].map(thin)).toEqual([0, 0, 0, 0, 0, 0]); });

/** A plate off centre in its cells, so nothing cancels by luck. Trailing edge up by `deg`. */
async function plate(deg: number, chord: number): Promise<{ Cd: number; Cl: number }> {
  const k = chord / 9, dims: [number, number, number] = [Math.round((80 * k) / 4) * 4, Math.round(38 * k) * 2, Math.round(28 * k) * 2];
  const g = new BoxGeometry(chord, 33.3 * k, 1.35 * k).rotateY((-deg * Math.PI) / 180).translate(dims[0] * 0.35, dims[1] / 2, dims[2] / 2 + 0.3);
  const v = voxelize({ positions: Float32Array.from(g.getAttribute('position').array), index: Uint32Array.from(g.index!.array), triPart: new Uint16Array(12), partNames: ['plate'], dims, N: Math.round(33 * k), cell: 1 });
  const r = await runCase(v.model, { U: 0.1, Re: 3e6, ground: 'none', les: true, wallModel: true }, k > 1 ? 3.5 : 9), f = v.model.frontalCells / (chord * 33.3 * k);
  console.log(`[measured] plate ${deg} deg, chord ${chord} cells: Cd ${(r.Cd * f).toFixed(3)} Cl ${(r.Cl * f).toFixed(3)}`);
  return { Cd: r.Cd * f, Cl: r.Cl * f };
}
it('gives a flat plate no lift, thin or thicker', async () => { for (const c of [9, 24]) expect(Math.abs((await plate(0, c)).Cl)).toBeLessThan(0.05); });
it('pushes an angled plate the right way', async () => { expect((await plate(12, 9)).Cl).toBeLessThan(-0.05); expect((await plate(-12, 9)).Cl).toBeGreaterThan(0.05); });
