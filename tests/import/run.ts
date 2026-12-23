import { appendFileSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import { defaults, place } from '../../src/geometry/place';
import { loadModel } from '../../src/import/load';
import { ImportError } from '../../src/import/types';
import { understand } from '../../src/import/understand';
import { ATTEMPTS, HealthCheck } from '../../src/solver/health';
import { LbmSolver } from '../../src/solver/lbm';
import { planRun } from '../../src/solver/plan';
import { device } from '../physics/gpu';
import { blenderFixtures, CASES } from './cases';

export const STEPS = 500;
/** Every file must open, voxelize and run 500 stable steps at Preview. */
export function shard(k: number, of: number): void {
  beforeAll(blenderFixtures);
  CASES.filter((_, i) => i % of === k).forEach((c) => it(c.name, async () => {
    const files = await c.files();
    if (c.fails) {
      const e = await loadModel(files).then(() => null, (x: unknown) => x);
      expect(e).toBeInstanceOf(ImportError);
      expect((e as ImportError).reason).toBe(c.fails); expect((e as ImportError).message).toMatch(/\w+ .+\.$/); expect((e as ImportError).fix).toMatch(/\w+ .+\.$/);
      return;
    }
    const t0 = performance.now(), m = await loadModel(files), t1 = performance.now(), u = understand(m, [...files.keys()][0]);
    if (c.via) expect(m.via).toBe(c.via);
    if (c.hides !== undefined) expect(u.hidden).toHaveLength(c.hides);
    const p = place(m, defaults(u), 64), t2 = performance.now();
    if (c.length) expect(Math.max(...p.size) / c.length).toBeCloseTo(1, 1);
    if (c.note) expect([...m.notes, ...p.warnings].join(' ')).toMatch(c.note);
    expect(p.model.frontalCells).toBeGreaterThan(0);
    const s = planRun(Math.max(...p.size), u.speed, 64, defaults(u).ground), d = await device();
    let top = NaN, tries = 0, bad = 0;
    for (const a of ATTEMPTS) {
      const solver = await LbmSolver.create(d, p.model, { ...s, ...a.settings }), h = new HealthCheck(solver); top = 0; bad = 0; tries++;
      solver.onForces = (f) => { if (!f.total.force.every(Number.isFinite)) bad++; };
      while (solver.steps < STEPS && top <= 0.4) { await solver.slice(Math.min(25, (STEPS - solver.steps) / 2)); const v = await h.maxSpeed(); top = Number.isNaN(v) ? Infinity : Math.max(top, v); }
      h.dispose(); solver.dispose(); if (top <= 0.4 && !bad) break;
    }
    const line = `[measured] ${c.name}: ${m.via}, ${u.type}, ${Math.max(...p.size).toPrecision(3)} m, ${(p.index.length / 3).toLocaleString('en')} triangles, ${(p.tunnel.cells / 1e6).toFixed(1)} M cells, U ${s.U.toPrecision(2)}, Re ${s.Re.toExponential(1)}, top speed ${top.toFixed(3)}${tries > 1 ? ` ON TRY ${tries}` : ''} | open ${((t1 - t0) / 1000).toFixed(1)} s, voxelize ${((t2 - t1) / 1000).toFixed(1)} s, run ${((performance.now() - t2) / 1000).toFixed(1)} s`;
    console.log(line); appendFileSync('out/import.log', line + '\n');
    expect(bad).toBe(0); expect(top).toBeLessThanOrEqual(0.4);
  }));
}
