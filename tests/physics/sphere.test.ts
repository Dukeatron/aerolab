import { describe, expect, it } from 'vitest';
import { sphere } from '../../src/geometry/analytic';
import { cached, report, runCase } from './gpu';

// From a perfectly uniform start the C code keeps the wake exactly mirror-symmetric, which real wakes are not. f16
// rounding breaks that symmetry, so f16 is compared with the oracle started from 1e-5 noise (seeded_ref.c).
describe('sphere against the C oracle', () => {
  for (const [title, file, precision, U, Re, T, les, wallModel, limit] of [
    ['Re 100', 'sphere14_slow', 'f16', 0.05, 100, 7, false, false, 0.01],
    ['Re 100,000, wall model off', 'sphere14_fast', 'f16', 0.1, 1e5, 14, true, false, 0.05],
    ['Re 100,000, wall model on', 'sphere14_wall', 'f32', 0.1, 1e5, 14, true, true, 0.05],
    ['Re 100,000, wall model on, seeded', 'sphere14_wall_seeded', 'f16', 0.1, 1e5, 14, true, true, 0.05],
  ] as const) it(`${title} (${precision})`, async () => {
    const ref = cached(file);
    const r = await runCase(sphere(14), { U, Re, ground: 'none', les, wallModel, precision }, T);
    const err = r.Cd / ref.Cd - 1;
    report(`sphere ${title} ${precision}`, r, `| C code Cd ${ref.Cd} (${(err * 100).toFixed(2)}%)`);
    expect(Math.abs(err)).toBeLessThan(limit);
  });
});
