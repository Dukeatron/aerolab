// Half-resolution flow textures shared by every view: velocity / U in rgb, pressure coefficient in a. Live and averaged.
import type { LbmSolver } from '../solver/lbm';
import type { Recorder, VolumeStats } from '../record/recorder';
import { bufferOf, C } from '../solver/lattice';

/** What the views draw from: the running solver, or a saved run. */
export interface FlowSource {
  readonly size: [number, number, number]; readonly live: GPUTexture; readonly mean: GPUTexture; readonly air: GPUTexture; readonly samples: number;
  updateLive(enc: GPUCommandEncoder): void; updateMean(enc: GPUCommandEncoder): void; dispose(): void;
}

export class FlowField implements FlowSource {
  readonly size: [number, number, number];
  readonly live: GPUTexture; readonly mean: GPUTexture; readonly air: GPUTexture;
  /** Number of samples in the average. */
  get samples(): number { return this.rec.samples; }
  private readonly params: GPUBuffer[] = [];
  private readonly pipe: Record<'live' | 'mean', GPUComputePipeline>;
  private readonly liveBind: GPUBindGroup[][]; private readonly meanBind: GPUBindGroup; private readonly count: GPUBuffer;
  constructor(private readonly s: LbmSolver, private readonly rec: Recorder) {
    const d = s.device, [NX, NY, NZ] = s.model.dims, T = s.f16 ? 'f16' : 'f32', k = s.f16 ? '*3.0517578125e-05' : '';
    this.size = [NX >> 1, NY >> 1, NZ >> 1]; const [X, Y, Z] = this.size;
    const tex = (format: GPUTextureFormat) => d.createTexture({ size: this.size, dimension: '3d', format, usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC });
    this.live = tex('rgba16float'); this.mean = tex('rgba16float');
    this.air = d.createTexture({ size: this.size, dimension: '3d', format: 'r8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    const air = new Uint8Array(X * Y * Z), f = s.model.flags;
    for (let z = 0, o = 0; z < Z; z++) for (let y = 0; y < Y; y++) for (let x = 0; x < X; x++, o++) {
      const c = ((2 * z) * NY + 2 * y) * NX + 2 * x; let n = 0;
      for (let q = 0; q < 8; q++) if (f[c + (q & 1) + ((q >> 1) & 1) * NX + (q >> 2) * NX * NY] !== 1) n++;
      air[o] = Math.round((n / 8) * 255);
    }
    d.queue.writeTexture({ texture: this.air }, air, { bytesPerRow: X, rowsPerImage: Y }, this.size);
    this.count = d.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const sum = (a: number) => C.map((c, i) => (c[a] ? `${c[a]! > 0 ? '+' : '-'}g${i}` : '')).join('').replace(/^\+/, '');
    const code = (body: string, extra: string) => /* wgsl */ `${s.f16 ? 'enable f16;' : ''}
struct P { nx: u32, ny: u32, nz: u32, x0: u32, first: u32, last: u32, U: f32, pad: u32 };
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read> s0: array<${T}>;
@group(0) @binding(2) var<storage, read> s1: array<${T}>;
@group(0) @binding(3) var<storage, read> s2: array<${T}>;
@group(0) @binding(4) var<storage, read> flags: array<u32>;
${extra}
fn cell(x: u32, y: u32, z: u32) -> array<f32,5> {
  let n = p.nx*p.ny*p.nz; let k = (z*p.ny+y)*p.nx+x;
  if (((flags[k >> 2u] >> ((k & 3u)*8u)) & 255u) == 1u) { return array<f32,5>(0.0, 0.0, 0.0, 0.0, 0.0); }
  ${C.map((_, i) => { const [b, q] = bufferOf(i); return `let g${i} = f32(s${b}[${q}u*n+k])${k};`; }).join(' ')}
  let d = ${C.map((_, i) => `g${i}`).join('+')}; let r = 1.0/((1.0+d)*p.U);
  return array<f32,5>((${sum(0)})*r, (${sum(1)})*r, (${sum(2)})*r, d/(1.5*p.U*p.U), 1.0);
}
@compute @workgroup_size(32, 2, 2) fn main(@builtin(global_invocation_id) id: vec3u) {
  let X = 2u*id.x;
  if (X < p.first || X >= p.last || id.x >= ${X}u || id.y >= ${Y}u || id.z >= ${Z}u) { return; }
  let x = X-p.x0;
  let a = cell(x, 2u*id.y, 2u*id.z); let b = cell(min(x+1u, p.nx-1u), 2u*id.y+1u, 2u*id.z+1u); // a diagonal pair cancels the cell-to-cell ripple
  let v = vec4f(a[0]+b[0], a[1]+b[1], a[2]+b[2], a[3]+b[3])/max(a[4]+b[4], 1.0);
  ${body}
}`;
    const make = (c: string) => d.createComputePipeline({ layout: 'auto', compute: { module: d.createShaderModule({ code: c }), entryPoint: 'main' } });
    this.pipe = {
      live: make(code('textureStore(out, id, v);', '@group(0) @binding(5) var out: texture_storage_3d<rgba16float, write>;')),
      mean: make(`@group(0) @binding(0) var<uniform> n: vec4f; @group(0) @binding(1) var<storage, read> acc: array<vec4f>; @group(0) @binding(2) var out: texture_storage_3d<rgba16float, write>;
@compute @workgroup_size(32, 2, 2) fn main(@builtin(global_invocation_id) id: vec3u) { if (id.x >= ${X}u || id.y >= ${Y}u || id.z >= ${Z}u) { return; } textureStore(out, id, acc[((id.z*${Y}u+id.y)*${X}u+id.x)*3u]*n.x); }`),
    };
    const bind = (pipe: GPUComputePipeline, last: GPUBindingResource) => s.slabs.map((b, i) => b.pop.map((pop) => d.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer: this.params[i]! } }, ...pop.map((buffer, q) => ({ binding: 1 + q, resource: { buffer } })), { binding: 4, resource: { buffer: b.flags } }, { binding: 5, resource: last }] })));
    for (const b of s.slabs) {
      const u = d.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }), a = new ArrayBuffer(32);
      new Uint32Array(a).set([b.nx, NY, NZ, b.x0, b.x0 + b.ghostL, b.x0 + b.nx - b.ghostR]); new Float32Array(a)[6] = s.settings.U; d.queue.writeBuffer(u, 0, a); this.params.push(u);
    }
    this.liveBind = bind(this.pipe.live, this.live.createView());
    this.meanBind = d.createBindGroup({ layout: this.pipe.mean.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: this.count } }, { binding: 1, resource: { buffer: rec.halfSums } }, { binding: 2, resource: this.mean.createView() }] });
  }
  private run(enc: GPUCommandEncoder, pipe: GPUComputePipeline, binds: GPUBindGroup[]): void {
    const p = enc.beginComputePass(); p.setPipeline(pipe);
    for (const b of binds) { p.setBindGroup(0, b); p.dispatchWorkgroups(Math.ceil(this.size[0] / 32), Math.ceil(this.size[1] / 2), Math.ceil(this.size[2] / 2)); }
    p.end();
  }
  updateLive(enc: GPUCommandEncoder): void { this.run(enc, this.pipe.live, this.liveBind.map((b) => b[this.s.current]!)); }
  updateMean(enc: GPUCommandEncoder): void { if (!this.samples) return; this.s.device.queue.writeBuffer(this.count, 0, new Float32Array([1 / this.samples, 0, 0, 0])); this.run(enc, this.pipe.mean, [this.meanBind]); }
  dispose(): void { for (const x of [this.live, this.mean, this.air, this.count, ...this.params]) x.destroy(); }
}

/** Velocity and pressure at half resolution as 16-bit values, four per cell. The copy is submitted, with anything already in `e`, before the first wait. */
export async function readTexture(d: GPUDevice, t: GPUTexture, size: readonly number[], e = d.createCommandEncoder()): Promise<Float16Array> {
  const [X, Y, Z] = size as [number, number, number], row = Math.ceil((X * 8) / 256) * 256, b = d.createBuffer({ size: row * Y * Z, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  e.copyTextureToBuffer({ texture: t }, { buffer: b, bytesPerRow: row, rowsPerImage: Y }, [X, Y, Z]); d.queue.submit([e.finish()]); await b.mapAsync(GPUMapMode.READ);
  const all = new Float16Array(b.getMappedRange()), out = new Float16Array(X * Y * Z * 4); for (let r = 0; r < Y * Z; r++) out.set(all.subarray((r * row) / 2, (r * row) / 2 + X * 4), r * X * 4); b.destroy(); return out;
}
/** A saved run's average flow. `show` swaps in one snapshot as the live picture. */
export class StoredFlow implements FlowSource {
  readonly size: [number, number, number]; readonly live: GPUTexture; readonly mean: GPUTexture; readonly air: GPUTexture; readonly samples: number;
  constructor(private readonly d: GPUDevice, half: VolumeStats, solid: Uint8Array, dims: readonly [number, number, number]) {
    this.size = half.region.size; this.samples = Math.max(1, half.samples); const [X, Y, Z] = this.size, usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST, tex = (format: GPUTextureFormat) => d.createTexture({ size: this.size, dimension: '3d', format, usage });
    this.live = tex('rgba16float'); this.mean = tex('rgba16float'); this.air = tex('r8unorm'); const v = new Float16Array(X * Y * Z * 4), a = new Uint8Array(X * Y * Z), [NX, NY] = dims;
    for (let z = 0, c = 0; z < Z; z++) for (let y = 0; y < Y; y++) for (let x = 0; x < X; x++, c++) { for (let i = 0; i < 4; i++) v[4 * c + i] = half.data[12 * c + i]!; const o = (2 * z * NY + 2 * y) * NX + 2 * x; let n = 0; for (let q = 0; q < 8; q++) if (!solid[o + (q & 1) + ((q >> 1) & 1) * NX + (q >> 2) * NX * NY]) n++; a[c] = Math.round((n / 8) * 255); }
    this.show(v); d.queue.writeTexture({ texture: this.mean }, v, { bytesPerRow: X * 8, rowsPerImage: Y }, this.size); d.queue.writeTexture({ texture: this.air }, a, { bytesPerRow: X, rowsPerImage: Y }, this.size);
  }
  show(v: Float16Array<ArrayBuffer>): void { this.d.queue.writeTexture({ texture: this.live }, v, { bytesPerRow: this.size[0] * 8, rowsPerImage: this.size[1] }, this.size); }
  updateLive(): void { /* already there */ } updateMean(): void { /* already there */ }
  dispose(): void { for (const t of [this.live, this.mean, this.air]) t.destroy(); }
}
