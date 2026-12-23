// The accuracy gate of Precision mode: Ahmed body, 25 degree slant, fixed ground. Arguments: cells along the length, iterations, processes, folder.
import { readRows, detect, PrecisionRun, StepFailed } from '../precision/run';
import { STEPS, writeCase } from '../precision/case';
import { judge, meshReport } from '../precision/judge';
import { REFERENCES } from '../src/app/samples';
import { arrange, defaults } from '../src/geometry/place';
import { understand } from '../src/import/understand';

const [fine = '64', iterations = '200', procs = '10', dir = '/tmp/aerolab-ahmed'] = process.argv.slice(2), model = REFERENCES.ahmed(), p = { ...defaults(understand(model, 'Ahmed')), type: 'vehicle' as const, ground: 'fixed' as const, clearance: 0.05, wheels: [], spinWheels: false, up: 'z' as const, forward: 'x' as const, flipForward: false, unit: 1 }, a = arrange(model, p), nu = 1.461e-5, V = (4.29e6 * nu) / 1.044;
const of = await detect(); if (!of) throw new Error('OpenFOAM was not found'); console.log(of.version, 'V', V.toFixed(2), 'size', a.size, 'area', a.frontal.toFixed(4));
const c = writeCase({ parts: [{ positions: Float32Array.from(a.positions), index: a.index }], size: a.size, clearance: 0.05, ground: 'fixed', V, nu, rho: 1.225, area: a.frontal, wheels: [], fine: Number(fine), iterations: Number(iterations), procs: Number(procs), about: [a.size[0] / 2, a.size[1] / 2, 0] }), run = new PrecisionRun(of, dir, Number(procs)); console.log('surface cell', c.surfaceCell.toFixed(5), 'first layer', c.first.toExponential(2)); await run.write(c); let log = '';
try { for (const s of STEPS) { const t = Date.now(), out = await run.step(s.id); if (s.id === 'check') log = out; console.log(s.say, ((Date.now() - t) / 1000).toFixed(1), 's'); if (s.id === 'check') { const m = meshReport(out); console.log('cells', m.cells, m.ok ? 'mesh ok' : m.faults); } } } catch (e) { if (e instanceof StepFailed) { console.log(e.message, '\n', e.said); process.exit(1); } throw e; }
const f = await readRows(`${dir}/postProcessing/total/0/force.dat`), q = 0.5 * 1.225 * V * V * a.frontal, y = await readRows(`${dir}/postProcessing/yPlus/0/yPlus.dat`).catch(() => []), cd = f.map((r) => r[1]! / q), v = judge(meshReport(log), cd, y.at(-1)?.at(-1) ?? NaN, true);
console.log('[measured] Cd', v.cd.toFixed(4), 'Cl', (f.slice(-500).reduce((s, r) => s + r[3]!, 0) / Math.min(500, f.length) / q).toFixed(4), 'drift', v.drift, 'y+', v.yPlus, v.reasons, 'against 0.2875:', `${((v.cd / 0.2875 - 1) * 100).toFixed(1)}%`);
