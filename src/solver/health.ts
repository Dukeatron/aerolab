// The stability watch of SPEC 5.3: NaN, or air faster than 0.4 in lattice units, means the run has failed.
import type { LbmSolver } from './lbm';
import { bufferOf, C } from './lattice';
import type { RunSettings } from './types';

export const SPEED_LIMIT = 0.4;
export const RETRY_TAU0 = 0.502;
/** What to try when a run fails, in order. The app tells the user whenever anything but the first is used. */
export const ATTEMPTS: readonly { settings: Partial<RunSettings>; tell: string }[] = [
  { settings: {}, tell: '' },
  { settings: { gentleStart: true }, tell: 'The first try was unstable, so this run started more gently. The measured part is not affected.' },
  { settings: { gentleStart: true, minTau0: RETRY_TAU0 }, tell: 'Earlier tries were unstable, so the air was made slightly thicker. Expect a small change in the numbers.' },
];

export class HealthCheck {
  private readonly out: GPUBuffer; private readonly read: GPUBuffer;
  private readonly pipe: GPUComputePipeline; private readonly binds: GPUBindGroup[][]; private readonly dims: GPUBuffer[] = [];
  constructor(private readonly s: LbmSolver) {
    const d = s.device, T = s.f16 ? 'f16' : 'f32', [, ny, nz] = s.model.dims;
    const g = C.map((_, i) => { const [b, k] = bufferOf(i); return `f32(s${b}[${k}u*n+k])`; });
    const sum = (a: number) => C.map((c, i) => (c[a] ? `${c[a]! > 0 ? '+' : '-'}g${i}` : '')).join('').replace(/^\+/, '');
    this.pipe = d.createComputePipeline({ layout: 'auto', compute: { entryPoint: 'main', module: d.createShaderModule({ code: /* wgsl */ `${s.f16 ? 'enable f16;' : ''}
@group(0) @binding(0) var<uniform> D: vec4u;
@group(0) @binding(1) var<storage, read> s0: array<${T}>;
@group(0) @binding(2) var<storage, read> s1: array<${T}>;
@group(0) @binding(3) var<storage, read> s2: array<${T}>;
@group(0) @binding(4) var<storage, read> flags: array<u32>;
@group(0) @binding(5) var<storage, read_write> top: atomic<u32>;
@compute @workgroup_size(64, 2, 2) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= D.x || id.y >= D.y || id.z >= D.z) { return; }
  let n = D.x*D.y*D.z; let k = (id.z*D.y+id.y)*D.x+id.x;
  if (((flags[k >> 2u] >> ((k & 3u)*8u)) & 255u) == 1u) { return; }
  ${g.map((e, i) => `let g${i} = ${e}${s.f16 ? '*3.0517578125e-05' : ''};`).join(' ')}
  let r = 1.0+${C.map((_, i) => `g${i}`).join('+')};
  let bits = bitcast<u32>(length(vec3f(${[0, 1, 2].map(sum).join(', ')})/r)) & 0x7fffffffu;
  atomicMax(&top, bits); // for positive floats the bit order is the number order, and NaN sorts highest
}` }) } });
    this.out = d.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
    this.read = d.createBuffer({ size: 4, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    this.binds = s.slabs.map((b) => {
      const u = d.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); d.queue.writeBuffer(u, 0, new Uint32Array([b.nx, ny, nz, 0])); this.dims.push(u);
      return b.pop.map((p) => d.createBindGroup({ layout: this.pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: u } },
        ...p.map((buffer, i) => ({ binding: 1 + i, resource: { buffer } })), { binding: 4, resource: { buffer: b.flags } }, { binding: 5, resource: { buffer: this.out } }] }));
    });
  }
  /** Fastest air anywhere, in lattice units. NaN if the run has blown up. */
  async maxSpeed(): Promise<number> {
    const { device: d, slabs, model } = this.s, e = d.createCommandEncoder(); e.clearBuffer(this.out);
    const p = e.beginComputePass(); p.setPipeline(this.pipe);
    slabs.forEach((b, i) => { p.setBindGroup(0, this.binds[i]![this.s.current]!); p.dispatchWorkgroups(Math.ceil(b.nx / 64), Math.ceil(model.dims[1] / 2), Math.ceil(model.dims[2] / 2)); });
    p.end(); e.copyBufferToBuffer(this.out, 0, this.read, 0, 4); d.queue.submit([e.finish()]);
    await this.read.mapAsync(GPUMapMode.READ); const v = new Float32Array(this.read.getMappedRange().slice(0))[0]!; this.read.unmap(); return v;
  }
  async ok(): Promise<boolean> { return (await this.maxSpeed()) <= SPEED_LIMIT; }
  dispose(): void { for (const b of [this.out, this.read, ...this.dims]) b.destroy(); }
}
