import { sphere } from '../geometry/analytic';
import { LbmSolver } from './lbm';

/** Raise when the solver gets faster or slower: speeds measured before then no longer count. */
export const KERNELS = 2;

/** Runs the real solver, forces included, for about `seconds` and returns million cell updates per second. */
export async function benchmark(device: GPUDevice, seconds = 5): Promise<number> {
  const model = sphere(24), cells = model.flags.length;
  const s = await LbmSolver.create(device, model, { U: 0.1, Re: 1e5, ground: 'none', les: true, wallModel: true });
  try {
    await s.slice(4);
    let pairs = 4; const t0 = performance.now(), first = s.steps;
    while (performance.now() - t0 < seconds * 1000) {
      const t = performance.now(); await s.slice(pairs);
      pairs = Math.max(1, Math.min(32, Math.round((pairs * 40) / Math.max(1, performance.now() - t))));
    }
    return (cells * (s.steps - first)) / (performance.now() - t0) / 1000;
  } finally { s.dispose(); }
}
