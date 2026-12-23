// "Export all data" must reopen in Python with the same values the app shows.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';
import { airField, Context, entriesFor, fieldScale, numbers } from '../../src/analysis/catalogue';
import { calculate } from '../../src/analysis/calculator';
import { forceInBox } from '../../src/analysis/forces';
import { fieldDef } from '../../src/analysis/fields';
import { everything } from '../../src/export/folder';
import { report } from '../../src/export/report';
import { SAMPLES } from '../../src/app/samples';
import { sampleRun } from './case';

const CHECK = `
import json, sys, runpy
from pathlib import Path
import numpy as np
d = Path(sys.argv[1]); m = runpy.run_path(str(d / 'open_in_python.py'), run_name='reader')
sys.argv = ['x', str(d)]
m = runpy.run_path(str(d / 'open_in_python.py'), run_name='reader')
out = {r['id']: float(r['value']) for r in m['table']('numbers.csv')}
sums = {f.name: [list(np.load(f).shape), float(np.nansum(np.load(f).astype('f8')))] for f in d.glob('*.npy')}
force = np.load(d / 'history_total.npy')
print(json.dumps({'numbers': out, 'arrays': sums, 'surface': len(m['table']('surface.csv')), 'fx': sum(float(r['fx_N']) for r in m['table']('surface.csv')), 'dictionary': [q['id'] for q in m['dictionary']['quantities']], 'finite': bool(np.isfinite(force).all())}))
`;
test('the whole export reopens in Python with the same values', async () => {
  const r = await sampleRun('Car', 48, 8, { probe: true, user: { mass: 1400, power: 100_000, crr: 0.01 } }), x = new Context(r, 120), n = numbers(x), dir = resolve('out/export-test'); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const part = SAMPLES.Car().parts[0]!, index = part.index ?? Uint32Array.from({ length: part.positions.length / 3 }, (_, i) => i); let files = 0, bytes = 0; for (const [name, d] of everything(x, 'Not settled', { positions: Float32Array.from(part.positions), index })) { writeFileSync(join(dir, name), d); files++; bytes += d.length; }
  const got = JSON.parse(execFileSync('python3', ['-c', CHECK, dir], { maxBuffer: 1e8 }).toString()) as { numbers: Record<string, number>; arrays: Record<string, [number[], number]>; surface: number; fx: number; dictionary: string[]; finite: boolean };
  console.log(`[measured] export: ${files} files, ${(bytes / 1e6).toFixed(0)} MB, ${Object.keys(got.numbers).length} numbers reopened in Python`);
  expect(Object.keys(got.numbers).sort()).toEqual(Object.keys(n).sort()); for (const [k, [v]] of Object.entries(n)) expect(got.numbers[k], k).toBe(v);
  expect(got.dictionary).toEqual(entriesFor('vehicle').map((e) => e.id)); expect(got.surface).toBe(r.surface.cells.length); expect(got.finite).toBe(true); expect(got.fx / n.drag![0]).toBeCloseTo(1, 2);
  const sp = airField(x, 'speed'), k = fieldScale(fieldDef('speed').unit, x); let sum = 0; for (const v of sp) if (Number.isFinite(v)) sum += v * k; expect(got.arrays['air_speed.npy']![1] / sum).toBeCloseTo(1, 5); const [X, Y, Z] = r.half.region.size; expect(got.arrays['air_speed.npy']![0]).toEqual([Z, Y, X]);
  const F = forceInBox(r, [0, 0, 0], r.meta.size), mid = r.meta.size[0] / 2 + 1e-4, front = forceInBox(r, [0, 0, 0], [mid, r.meta.size[1], r.meta.size[2]]), rear = forceInBox(r, [mid + 1e-5, 0, 0], r.meta.size); expect(F[0] / n.drag![0], 'a box around everything holds all the drag').toBeCloseTo(1, 2); expect((front[0] + rear[0]) / F[0]).toBeCloseTo(1, 6);
  // The plain script must also work as the user would run it.
  expect(execFileSync('python3', [join(dir, 'open_in_python.py')]).toString()).toContain('km/h, Not settled');
  const page = report(x, 'Not settled', [], null, 'About accuracy.'); writeFileSync('out/report-test.html', page); expect(page).not.toMatch(/NaN|undefined|Infinity|<script/); expect(calculate('cla / cda', Object.fromEntries(Object.entries(n).map(([a, [b]]) => [a, b])))).toBeCloseTo(n.cl![0] / n.cd![0], 6);
}, 120_000);
