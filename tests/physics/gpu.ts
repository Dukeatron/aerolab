import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { create, globals } from 'webgpu';
import { LbmSolver, openDevice, type ForceSample } from '../../src/solver/lbm';
import type { RunSettings, VoxelModel } from '../../src/solver/types';

Object.assign(globalThis, globals);
// Held for the process lifetime: Dawn's device dies if its instance is collected.
const gpu = create([]) as GPU;
let shared: Promise<GPUDevice> | null = null;
export const device = (): Promise<GPUDevice> => (shared ??= openDevice(gpu));

export const root = (process.env.AEROLAB_ROOT ?? process.cwd()) + '/';
export const buildRef = (): void => { execFileSync('sh', [root + 'scripts/build-ref.sh']); };

/** Coefficients the C oracle printed for a cached case. */
export function cached(name: string): { Cd: number; Cs: number; Cl: number } {
  const text = readFileSync(`${root}reference/cache/${name}.txt`, 'utf8');
  const m = /Cd=(\S+) Cs=(\S+) Cl=(\S+)/.exec(text);
  if (!m) throw new Error(`No cached reference result for ${name}; run npm run ref:cache`);
  return { Cd: +m[1]!, Cs: +m[2]!, Cl: +m[3]! };
}

export interface CaseResult { Cd: number; Cs: number; Cl: number; samples: ForceSample[]; mlups: number; steps: number }

/** Adds uniform noise of the given width to the starting air, as reference/seeded_ref.c does. */
async function disturb(s: LbmSolver, width: number): Promise<void> {
  const f = await s.readPopulations(), n = s.model.flags.length;
  let r = 1;
  for (let i = 0; i < f.length; i++) {
    r = (Math.imul(r, 1664525) + 1013904223) >>> 0;
    if (s.model.flags[i % n] !== 1) f[i]! += width * (r / 2 ** 32 - 0.5);
  }
  s.writePopulations(f);
}

/** Runs for T = N/U time units and averages the second half, as the oracle does. */
export async function runCase(model: VoxelModel, s: RunSettings, T: number, seed = 0): Promise<CaseResult> {
  const solver = await LbmSolver.create(await device(), model, s);
  if (seed) await disturb(solver, seed);
  const steps = Math.floor((T * model.N) / s.U / 2) * 2, samples: ForceSample[] = [];
  solver.onForces = (f) => samples.push(f);
  const cells = model.dims[0] * model.dims[1] * model.dims[2], t0 = performance.now();
  const pairs = Math.max(1, Math.min(64, Math.round(2e7 / cells)));
  while (solver.steps < steps) {
    await solver.slice(Math.min(pairs, (steps - solver.steps) / 2));
    const last = samples.at(-1);
    if (last && !Number.isFinite(last.total.force[0])) { solver.dispose(); throw new Error(`Diverged by step ${solver.steps}`); }
  }
  const secs = (performance.now() - t0) / 1000;
  solver.dispose();
  const q = 0.5 * s.U * s.U * model.frontalCells, tail = samples.filter((f) => f.step > steps / 2);
  const mean = (a: number) => tail.reduce((v, f) => v + f.total.force[a]!, 0) / tail.length / q;
  return { Cd: mean(0), Cs: mean(1), Cl: mean(2), samples, mlups: (cells * steps) / secs / 1e6, steps };
}

export const report = (name: string, r: CaseResult, extra = ''): void =>
  console.log(`[measured] ${name}: Cd ${r.Cd.toFixed(4)} Cs ${r.Cs.toFixed(4)} Cl ${r.Cl.toFixed(4)} | ${r.steps} steps, ${r.mlups.toFixed(0)} MLUPS ${extra}`);
