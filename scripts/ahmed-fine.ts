// Fine-preset evidence for SPEC section 13: the Ahmed body in the prototype tunnel, with drag by region and the
// unsteadiness of the oncoming air. Usage: scripts/run-ts.sh scripts/ahmed-fine.ts N T f16|f32 [minTau0]
import { ahmed } from '../src/geometry/analytic';
import { C, Q } from '../src/solver/lattice';
import { LbmSolver } from '../src/solver/lbm';
import { device } from '../tests/physics/gpu';
const N = Number(process.argv[2] ?? 160), T = Number(process.argv[3] ?? 6), precision = (process.argv[4] ?? 'f16') as 'f16' | 'f32';
const minTau0 = Number(process.argv[5] ?? 0), U = 0.1, m = ahmed(N, true);
const s = await LbmSolver.create(await device(), m, { U, Re: 4.29e6, ground: 'moving', les: true, wallModel: true, precision, minTau0 });
const parts: number[][] = [], q = 0.5 * U * U * m.frontalCells, steps = (T * N) / U;
s.onForces = (f) => parts.push([f.total.force[0], ...f.parts.map((p) => p.force[0]), f.total.force[2], f.total.pressure[0]]);
const pairs = Math.max(1, Math.min(32, Math.round(4e7 / m.flags.length)));
while (s.steps < steps) await s.slice(Math.min(pairs, Math.ceil((steps - s.steps) / 2)));
const mean = (c: number, a: number, b: number) => { const p = parts.slice(Math.floor(a * parts.length), Math.floor(b * parts.length)); return p.reduce((v, r) => v + r[c]!, 0) / p.length / q; };
const f = (v: number) => v.toFixed(3);
console.log(`N ${N} ${precision} T ${T} tau0 ${s.tau0.toFixed(6)}: Cd ${f(mean(0, 0.5, 1))} (thirds of window ${[0, 1, 2].map((i) => f(mean(0, 0.5 + i / 6, 0.5 + (i + 1) / 6))).join(' ')}) | front ${f(mean(1, 0.5, 1))} middle ${f(mean(2, 0.5, 1))} slant ${f(mean(3, 0.5, 1))} base ${f(mean(4, 0.5, 1))} | Cl ${f(mean(5, 0.5, 1))}`);
const p = await s.readPopulations(), [NX, NY, NZ] = m.dims, n = NX * NY * NZ, out: string[] = [];
for (const at of [0.3, 0.6, 0.8]) {
  // Deviation from the smooth local flow: a second difference in y, over the upper half of the tunnel.
  const x = Math.floor(at * N), u = (y: number, z: number): number => { const k = (z * NY + y) * NX + x; let d = 1, v = 0; for (let i = 0; i < Q; i++) { d += p[i * n + k]!; v += C[i]![0] * p[i * n + k]!; } return v / d; };
  let e = 0, c = 0;
  for (let z = NZ >> 1; z < NZ - 2; z++) for (let y = 2; y < NY - 2; y++) { e += (u(y, z) - 0.5 * (u(y - 2, z) + u(y + 2, z))) ** 2; c++; }
  out.push(`${at} L from inlet ${((100 * Math.sqrt(e / c)) / U).toFixed(3)}%`);
}
console.log('  small-scale unsteadiness ahead of the body: ' + out.join(', '));
process.exit(0);
