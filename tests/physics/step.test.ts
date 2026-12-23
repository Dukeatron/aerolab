import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { ahmed, sphere } from '../../src/geometry/analytic';
import { feq, Q } from '../../src/solver/lattice';
import { LbmSolver } from '../../src/solver/lbm';
import type { VoxelModel } from '../../src/solver/types';
import { buildRef, device, root } from './gpu';

beforeAll(buildRef);

describe('one step from a random state matches the C code', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aerolab-'));
  const cases: [string, () => VoxelModel, number, boolean, boolean][] = [
    ['sphere', () => sphere(12), 100, false, false], ['sphere', () => sphere(12), 1e5, true, true],
    ['ahmed', () => ahmed(32), 4.29e6, true, true], ['ahmed', () => ahmed(32), 4.29e6, true, false],
  ];
  for (const [name, make, Re, les, wall] of cases) it(`${name} Re ${Re} les ${les} wall ${wall}`, async () => {
    const model = make(), n = model.flags.length, U = 0.1;
    // Noise about a uniform stream, with solids at rest.
    let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
    const f = new Float32Array(Q * n);
    for (let k = 0; k < n; k++) if (model.flags[k] !== 1) {
      const d = 0.02 * rnd(), a = U * (1 + 0.3 * rnd()), b = 0.3 * U * rnd(), c = 0.3 * U * rnd();
      for (let i = 0; i < Q; i++) f[i * n + k] = feq(i, d, a, b, c) + 2e-4 * rnd();
    }
    const inp = join(dir, 'in.f32'), out = join(dir, 'out.f32');
    writeFileSync(inp, new Uint8Array(f.buffer));
    const text = execFileSync(root + 'reference/step', [name, String(model.N), String(U), String(Re), les ? '1' : '0', wall ? '1' : '0', '1', inp, out], { encoding: 'utf8' });
    const raw = readFileSync(out), ref = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    const s = await LbmSolver.create(await device(), model, { U, Re, ground: name === 'ahmed' ? 'moving' : 'none', les, wallModel: wall, precision: 'f32' });
    s.writePopulations(f);
    s.singleStep();
    const got = await s.readPopulations();
    // The oracle never touches solid cells; neither do we. Its force is for this one step.
    let worst = 0, at = 0;
    for (let j = 0; j < got.length; j++) { const e = Math.abs(got[j]! - ref[j]!); if (!(e <= worst)) { worst = e; at = j; } }
    const cell = at % n, X = cell % model.dims[0];
    console.log(`[measured] single step ${name} wall=${wall}: max difference ${worst.toExponential(2)} (direction ${Math.floor(at / n)}, x=${X}, flag ${model.flags[cell]}); C force ${text.trim()}`);
    s.dispose();
    expect(worst).toBeLessThan(1e-5);
  });
});

