import { describe, expect, it } from 'vitest';
import { fromInside, sphere } from '../../src/geometry/analytic';
import { C, feq, Q } from '../../src/solver/lattice';
import { LbmSolver } from '../../src/solver/lbm';
import type { RunSettings } from '../../src/solver/types';
import { device, runCase } from './gpu';


const base: RunSettings = { U: 0.1, Re: 1e4, ground: 'none', les: true, wallModel: false };

// At Re 1,000. Above roughly Re 10,000 the scheme itself, C oracle included, amplifies round-off-sized noise in
// free air: seeded with 1e-7 noise the oracle reaches a 28% speed error by step 1,400 at Re 10,000 (N = 32).
// This test checks the port's arithmetic, so it runs where the scheme is linearly stable.
describe('uniform flow in an empty tunnel, 1,000 steps', () => {
  for (const [precision, limit] of [['f32', 1e-4], ['f16', 1e-3]] as const) it(precision, async () => {
    const model = fromInside([96, 32, 32], 32, () => false, 'empty');
    const s = await LbmSolver.create(await device(), model, { ...base, Re: 1000, precision });
    for (let i = 0; i < 10; i++) await s.slice(50);
    const f = await s.readPopulations(), n = 96 * 32 * 32; s.dispose();
    let worst = 0;
    for (let k = 0; k < n; k++) {
      let d = 0; const u = [0, 0, 0];
      for (let i = 0; i < Q; i++) { const v = f[i * n + k]!; d += v; for (let a = 0; a < 3; a++) u[a]! += C[i]![a]! * v; }
      worst = Math.max(worst, Math.hypot(u[0]! / (1 + d) - 0.1, u[1]!, u[2]!) / 0.1);
    }
    console.log(`[measured] uniform flow ${precision}: worst speed error ${(worst * 100).toExponential(2)}%`);
    expect(worst).toBeLessThan(limit);
  });
});

it('2D Taylor-Green vortex decays at exp(-2 nu k^2 t)', async () => {
  // The vortex is symmetric about free-slip walls, so the tunnel's own side walls bound one cell of it exactly.
  const L = 64, NX = 4, n = NX * L * L, U = 0.03, nu = 0.02, k = Math.PI / L;
  const model = fromInside([NX, L, L], L, () => false, 'empty');
  const s = await LbmSolver.create(await device(), model,
    { U, Re: (U * L) / nu, ground: 'none', les: false, wallModel: false, precision: 'f32', periodicX: true });
  const f = new Float32Array(Q * n);
  for (let z = 0; z < L; z++) for (let y = 0; y < L; y++) {
    const Y = (y + 0.5) * k, Z = (z + 0.5) * k;
    const v = U * Math.sin(Y) * Math.cos(Z), w = -U * Math.cos(Y) * Math.sin(Z);
    const d = 3 * (U * U / 4) * (Math.cos(2 * Y) + Math.cos(2 * Z));
    for (let x = 0; x < NX; x++) for (let i = 0; i < Q; i++) f[i * n + (z * L + y) * NX + x] = feq(i, d, 0, v, w);
  }
  s.writePopulations(f);
  const energy = async () => {
    const p = await s.readPopulations(); let e = 0;
    for (let c = 0; c < n; c++) {
      let d = 0; const u = [0, 0, 0];
      for (let i = 0; i < Q; i++) { const v = p[i * n + c]!; d += v; for (let a = 0; a < 3; a++) u[a]! += C[i]![a]! * v; }
      e += (u[0]! ** 2 + u[1]! ** 2 + u[2]! ** 2) / (1 + d) ** 2;
    }
    return e;
  };
  await s.slice(50); await s.slice(50);
  const t0 = s.steps, e0 = await energy();
  for (let i = 0; i < 10; i++) await s.slice(50);
  const rate = -Math.log((await energy()) / e0) / (s.steps - t0) / 2, want = 2 * nu * k * k;
  s.dispose();
  console.log(`[measured] Taylor-Green rate ${rate.toExponential(4)}, theory ${want.toExponential(4)} (${((rate / want - 1) * 100).toFixed(2)}%)`);
  expect(Math.abs(rate / want - 1)).toBeLessThan(0.01);
});

it('splitting the grid into slabs does not change the answer', async () => {
  const one = sphere(12), two = sphere(12), s = { ...base, Re: 1e5, precision: 'f32' as const };
  const a = await runCase(one, s, 2);
  const limit = 7 * 4 * one.dims[1] * one.dims[2] * 60;   // at most 58 planes per slab
  const solver = await LbmSolver.create(await device(), two, { ...s, maxBinding: limit });
  const slabs = solver.slabs.length; solver.dispose();
  const b = await runCase(two, { ...s, maxBinding: limit }, 2);
  console.log(`[measured] 1 slab Cd ${a.Cd.toFixed(6)}, ${slabs} slabs Cd ${b.Cd.toFixed(6)}`);
  expect(slabs).toBeGreaterThan(2);
  expect(Math.abs(a.Cd - b.Cd)).toBeLessThan(1e-3 * a.Cd);
});

it('a closed box at rest touching the ground feels no force', async () => {
  const model = fromInside([60, 40, 30], 20, (x, y, z) => x > 20 && x < 40 && y > 12 && y < 28 && z < 12, 'box');
  const s = await LbmSolver.create(await device(), model, { U: 1e-12, Re: 1, ground: 'fixed', les: false, wallModel: false, minTau0: 0.6, precision: 'f32' });
  let worst = 0;
  s.onForces = (f) => { worst = Math.max(worst, ...f.total.force.map(Math.abs)); };
  await s.slice(50); s.dispose();
  console.log(`[measured] box at rest: largest force ${worst.toExponential(2)} (lattice units)`);
  expect(worst).toBeLessThan(1e-6);
});
