import { expect, it } from 'vitest';
import { sphere } from '../../src/geometry/analytic';
import { Recorder, SAMPLE_EVERY } from '../../src/record/recorder';
import { C } from '../../src/solver/lattice';
import { LbmSolver } from '../../src/solver/lbm';
import { BSTRIDE, EMPTY } from '../../src/solver/types';
import { device } from './gpu';

it('running statistics match a direct calculation from stored steps', async () => {
  const m = sphere(10), U = 0.1, FROM = 40, END = 100, [X, Y, Z] = m.dims, n = X * Y * Z;
  const s = await LbmSolver.create(await device(), m, { U, Re: 1e5, ground: 'none', les: true, wallModel: true, precision: 'f32' }), rec = new Recorder(s, FROM, END);
  const wake = [Math.floor(X * 0.5), Y >> 1, Z >> 1] as const, kp = (wake[2] * Y + wake[1]) * X + wake[0]; expect(rec.addProbe(...wake, 'wake')).toBe(true);
  s.afterPair = (enc, step) => rec.encode(enc, step);
  const near = rec.near, sum = new Float64Array(near.size[0] * near.size[1] * near.size[2] * 5), forces: number[] = []; let probe = 0, count = 0, last: Float32Array | null = null;
  s.onForces = (f) => { if (f.step > FROM && (f.step - FROM) % SAMPLE_EVERY === 0) forces.push(f.total.force[0]); };
  // The odd state inside each pair is rebuilt with a second solver that takes single steps.
  const t = await LbmSolver.create(await device(), m, { U, Re: 1e5, ground: 'none', les: true, wallModel: true, precision: 'f32' });
  while (s.steps < END) {
    await s.slice(1); t.singleStep(); const odd = await t.readPopulations(); t.singleStep(); last = await t.readPopulations();
    const at = (k: number) => { let d = 0; const u = [0, 0, 0]; for (let i = 0; i < 19; i++) { const g = 0.5 * (odd[i * n + k]! + last![i * n + k]!); d += g; for (let a = 0; a < 3; a++) u[a]! += C[i]![a]! * g; } return [...u.map((v) => v / (1 + d) / U), d / (1.5 * U * U)]; };
    probe = at(kp)[0]!;
    if (s.steps <= FROM || (s.steps - FROM) % SAMPLE_EVERY) continue; count++;
    for (let z = 0, o = 0; z < near.size[2]; z++) for (let y = 0; y < near.size[1]; y++) for (let x = 0; x < near.size[0]; x++, o += 5) { const k = ((z + near.min[2]) * Y + y + near.min[1]) * X + x + near.min[0]; if (m.flags[k] === 1) continue; const v = at(k); for (let a = 0; a < 4; a++) sum[o + a]! += v[a]!; sum[o + 4]! += v[0]! ** 2; }
  }
  const v = await rec.volume('near'); expect(v.samples).toBe(count); let worst = 0; for (let c = 0; c < sum.length / 5; c++) { for (let a = 0; a < 5; a++) worst = Math.max(worst, Math.abs(v.data[c * 12 + a]! - sum[c * 5 + a]! / count)); }
  const sf = await rec.surface(), drag = sf.data.reduce((a, q, i) => a + (i % 12 === 4 ? q : 0), 0), direct = forces.reduce((a, b) => a + b, 0) / count, pr = await rec.probeSeries();
  let real = 0; for (let o = 0; o < m.boundary.length; o += BSTRIDE) if (m.boundary[o] !== EMPTY) real++;
  console.log(`[measured] statistics: worst difference ${worst.toExponential(1)} over ${sum.length / 5} cells; surface drag ${drag.toFixed(5)} against ${direct.toFixed(5)}`);
  expect(worst).toBeLessThan(1e-4); expect(sf.cells.length).toBe(real); expect(Math.abs(drag / direct - 1)).toBeLessThan(1e-4); expect(Math.abs(pr.data[(pr.count - 1) * 4]! - probe)).toBeLessThan(1e-4);
  expect((await rec.taps()).count).toBe(count); rec.dispose(); s.dispose(); t.dispose();
});
