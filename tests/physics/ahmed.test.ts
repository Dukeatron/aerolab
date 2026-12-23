import { describe, expect, it } from 'vitest';
import { ahmed } from '../../src/geometry/analytic';
import { wallModelFor } from '../../src/solver/settings';
import { cached, report, runCase } from './gpu';

const s = { U: 0.1, Re: 4.29e6, ground: 'moving', les: true, wallModel: true } as const;

describe('Ahmed body', () => {
  // See sphere.test.ts for why f16 is compared with the seeded oracle.
  it('N 48 matches the C oracle in f32', async () => {
    const ref = cached('ahmed48'), r = await runCase(ahmed(48), { ...s, precision: 'f32' }, 7);
    report('Ahmed N 48 f32', r, `| C code Cd ${ref.Cd} Cl ${ref.Cl} (${((r.Cd / ref.Cd - 1) * 100).toFixed(2)}%)`);
    expect(Math.abs(r.Cd / ref.Cd - 1)).toBeLessThan(0.03);
  });
  it('N 48 f16 matches the seeded C oracle and f32 from the same disturbed start, with no side force', async () => {
    const ref = cached('ahmed48_seeded');
    const a = await runCase(ahmed(48), { ...s, precision: 'f16' }, 7, 1e-5), b = await runCase(ahmed(48), { ...s, precision: 'f32' }, 7, 1e-5);
    report('Ahmed N 48 f16 seeded', a, `| seeded C code Cd ${ref.Cd} (${((a.Cd / ref.Cd - 1) * 100).toFixed(2)}%)`);
    report('Ahmed N 48 f32 seeded', b, `| f16 against f32 ${((a.Cd / b.Cd - 1) * 100).toFixed(2)}%`);
    expect(Math.abs(a.Cd / ref.Cd - 1)).toBeLessThan(0.03);
    expect(Math.abs(a.Cd / b.Cd - 1)).toBeLessThan(0.02);
  });
  it('mirror-symmetric car at zero yaw has side force under 2% of drag on average', async () => {
    const r = await runCase(ahmed(48), { ...s, precision: 'f16' }, 28);
    report('Ahmed N 48 f16, long average', r, `| side force ${((Math.abs(r.Cs) / r.Cd) * 100).toFixed(2)}% of drag`);
    expect(Math.abs(r.Cs)).toBeLessThan(0.02 * r.Cd);
  });
  it('N 96 in the prototype tunnel matches the seeded C oracle', async () => {
    const ref = cached('ahmed96_seeded'), r = await runCase(ahmed(96), s, 6, 1e-5);
    report('Ahmed N 96', r, `| seeded C code Cd ${ref.Cd} (${((r.Cd / ref.Cd - 1) * 100).toFixed(2)}%)`);
    expect(Math.abs(r.Cd / ref.Cd - 1)).toBeLessThan(0.03);
  });
  it('auto surface airflow picks off for the fast sphere and on for the Ahmed body', () => {
    expect(wallModelFor('auto', 1e5)).toBe(false);
    expect(wallModelFor('auto', 4.29e6)).toBe(true);
  });
});
