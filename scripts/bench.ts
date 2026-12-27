// Where the time goes. Usage: scripts/run-ts.sh scripts/bench.ts [N ...]
// Reports the solver on the sample car, alone and with recording, and the chip's own limit for moving the same data.
import { defaults, place } from '../src/geometry/place';
import { SAMPLES } from '../src/app/samples';
import { understand } from '../src/import/understand';
import { Recorder } from '../src/record/recorder';
import { LbmSolver } from '../src/solver/lbm';
import { planRun } from '../src/solver/plan';
import type { VoxelModel } from '../src/solver/types';
import { device } from '../tests/physics/gpu';

const d = await device(), sizes = process.argv.slice(2).map(Number), f = (v: number, k = 0): string => v.toFixed(k).padStart(7);
/** Median of five timings of `pairs` pairs of steps, in million cell updates per second. */
async function speed(m: VoxelModel, settings: ReturnType<typeof planRun>, how: 'alone' | 'recording'): Promise<number> {
  const s = await LbmSolver.create(d, m, settings), n = m.flags.length, pairs = Math.max(2, Math.min(64, Math.round(3e8 / n))), out: number[] = [], total = 40 * pairs;
  const rec = how === 'recording' ? new Recorder(s, 2, total) : null; if (rec) s.afterPair = (p, step) => rec.encode(p, step);
  await s.slice(pairs); for (let i = 0; i < 5; i++) { const t = performance.now(); await s.slice(pairs); out.push((n * 2 * pairs) / (performance.now() - t) / 1000); }
  rec?.dispose(); s.dispose(); return out.sort((a, b) => a - b)[2]!;
}
/** The same bytes read and written per cell as one step, in order and with no arithmetic: no two-copy scheme can beat this. */
async function limit(n: number): Promise<number> {
  const make = (dirs: number) => d.createBuffer({ size: dirs * 2 * n, usage: GPUBufferUsage.STORAGE }), A = [7, 6, 6].map(make), B = [7, 6, 6].map(make), T = d.features.has('shader-f16') ? 'f16' : 'f32'; if (T === 'f32') return NaN;
  const code = `enable f16; ${[0, 1, 2].map((i) => `@group(0) @binding(${i}) var<storage, read> a${i}: array<f16>; @group(0) @binding(${3 + i}) var<storage, read_write> b${i}: array<f16>;`).join(' ')}
@compute @workgroup_size(128) fn main(@builtin(global_invocation_id) id: vec3u, @builtin(num_workgroups) w: vec3u) { let k = id.y*w.x*128u+id.x; if (k >= ${n}u) { return; } ${[7, 6, 6].map((q, i) => Array.from({ length: q }, (_, j) => `b${i}[${j * n}u+k] = a${i}[${j * n}u+k];`).join(' ')).join(' ')} }`;
  const pipe = d.createComputePipeline({ layout: 'auto', compute: { module: d.createShaderModule({ code }), entryPoint: 'main' } }), bind = [[A, B], [B, A]].map(([p, q]) => d.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [...p!, ...q!].map((buffer, binding) => ({ binding, resource: { buffer } })) }));
  const reps = Math.max(4, Math.round(6e8 / n)), out: number[] = [], g = Math.ceil(n / 128), rows = Math.ceil(g / 65535);
  for (let i = 0; i < 6; i++) { const e = d.createCommandEncoder(), p = e.beginComputePass(); p.setPipeline(pipe); for (let r = 0; r < reps; r++) { p.setBindGroup(0, bind[r & 1]!); p.dispatchWorkgroups(rows > 1 ? 65535 : g, rows); } p.end(); const t = performance.now(); d.queue.submit([e.finish()]); await d.queue.onSubmittedWorkDone(); if (i) out.push((n * reps) / (performance.now() - t) / 1000); }
  for (const b of [...A, ...B]) b.destroy(); return out.sort((a, b) => a - b)[2]!;
}
console.log('Sample car, 120 km/h, moving ground. Million cell updates per second (median of 5).\n     N   cells (M)  boundary   alone  recording   limit  place+voxelize ms');
for (const N of sizes.length ? sizes : [64, 96, 160]) {
  const model = SAMPLES.Car(), p0 = defaults(understand(model)), t0 = performance.now(), g = place(model, p0, N), ms = performance.now() - t0, m = g.model, plan = planRun(Math.max(...g.size), 120, N, p0.ground);
  const alone = await speed(m, plan, 'alone'), rec = await speed(m, plan, 'recording'), top = await limit(m.flags.length);
  console.log(`${f(N)} ${f(m.flags.length / 1e6, 2)} ${f(m.boundary.length / 20)}   ${f(alone)} ${f(rec)}   ${f(top)} ${f(ms)}`);
}
process.exit(0);
