// Runs a sample from shape to complete run data, the way the app does.
import { type SampleName, SAMPLES } from '../../src/app/samples';
import type { RunData } from '../../src/analysis/run';
import { defaults, place, type Placement } from '../../src/geometry/place';
import type { ImportedModel } from '../../src/import/types';
import { SPEED, understand } from '../../src/import/understand';
import { collect, describe, HistoryLog, NO_USER } from '../../src/record/collect';
import { Recorder } from '../../src/record/recorder';
import { LbmSolver } from '../../src/solver/lbm';
import { AIR, planRun } from '../../src/solver/plan';
import { device } from './gpu';

export async function sampleRun(name: SampleName | ImportedModel, N: number, T: number, o: { change?: Partial<Placement>; kmh?: number; probe?: boolean; user?: Partial<RunData['meta']['user']> } = {}): Promise<RunData> {
  const m = typeof name === 'string' ? SAMPLES[name]() : name, label = typeof name === 'string' ? name : 'Model', u = understand(m, label), p = { ...defaults(u), ...o.change }, S = place(m, p, N), kmh = o.kmh ?? SPEED[p.type], plan = planRun(Math.max(...S.size), kmh, N, p.ground);
  const q = await LbmSolver.create(await device(), S.model, plan), total = 2 * Math.ceil((T * N) / plan.U / 2), rec = new Recorder(q, 2 * Math.ceil((4 * N) / plan.U / 2), total), log = new HistoryLog(S.model.partCount);
  if (o.probe) rec.addProbe(S.shift[0] + S.size[0] / S.tunnel.cell + 0.4 * N, S.tunnel.dims[1] / 2, S.shift[2] + (0.6 * S.size[2]) / S.tunnel.cell, 'Behind'); q.afterPair = (e, s) => rec.encode(e, s); q.onForces = (s) => log.push(s);
  while (q.steps < total) await q.slice(Math.min(20, (total - q.steps) / 2));
  const r = await collect(describe({ id: `test-${label.toLowerCase()}`, name: label, preset: `N ${N}`, airflow: 'auto', kmh, density: AIR.density, viscosity: AIR.viscosity, modelHash: '', level: 'Everything', attempt: '', wind: 0, check: '', user: { ...NO_USER, ...o.user } }, q, S, p, S), q, rec, log); r.meta.status = 'done'; rec.dispose(); q.dispose(); return r;
}
