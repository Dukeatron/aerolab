import { bufferOf, feq, Q, SPLIT } from './lattice';
import { tau0For } from './settings';
import { BSTRIDE, EMPTY, FSTRIDE, GROUP, type PartForces, type RunSettings, type VoxelModel } from './types';
import { boundaryKernel, bulkKernel, forcesKernel, haloKernel, lineGroups, PARAMS_BYTES } from './wgsl';

/** Pairs of steps recorded per submission. */
const HISTORY = 64;

export interface Slab {
  x0: number;               // global x of local x = 0
  nx: number;               // local size including ghosts
  ghostL: number; ghostR: number;
  n: number;
  pop: [GPUBuffer[], GPUBuffer[]];
  flags: GPUBuffer;
  boundary: GPUBuffer | null; bcount: number;
  boundaryData: Uint32Array;
  force: GPUBuffer | null;
  groups: number; groupPart: Uint32Array;
  params: [GPUBuffer, GPUBuffer];
  bulkBind: [GPUBindGroup, GPUBindGroup];
  boundaryBind: [GPUBindGroup, GPUBindGroup] | null;
  history: GPUBuffer | null; slots: GPUBuffer | null; forceBind: GPUBindGroup | null;
}

/** Forces for every part, averaged over one pair of steps, in lattice units. */
export interface ForceSample { step: number; parts: PartForces[]; total: PartForces }

export function requiredLimits(a: GPUAdapter): Record<string, number> {
  return {
    maxStorageBufferBindingSize: a.limits.maxStorageBufferBindingSize,
    maxBufferSize: a.limits.maxBufferSize,
    maxStorageBuffersPerShaderStage: Math.min(10, a.limits.maxStorageBuffersPerShaderStage),
  };
}
export async function openDevice(gpu: GPU): Promise<GPUDevice> {
  const a = await gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!a) throw new Error('No GPU is available');
  const want: GPUFeatureName[] = ['shader-f16', 'timestamp-query', 'float32-filterable'];
  return a.requestDevice({ requiredFeatures: want.filter((x) => a.features.has(x)), requiredLimits: requiredLimits(a) });
}

export class LbmSolver {
  readonly slabs: Slab[] = [];
  readonly f16: boolean;
  readonly tau0: number; readonly nu: number;
  steps = 0;
  /** Called with every pair-averaged force sample, in order. */
  onForces: ((s: ForceSample) => void) | null = null;
  /** Lets recording add work after each pair of steps, in the solver's own pass: opening one per pair costs time. */
  afterPair: ((pass: GPUComputePassEncoder, step: number) => void) | null = null;
  private pipes!: { bulk: GPUComputePipeline; boundary: GPUComputePipeline; forces: GPUComputePipeline; halo: GPUComputePipeline };
  private halos: [GPUBindGroup, GPUBindGroup][] = [];
  private owned: GPUBuffer[] = [];
  private staging: GPUBuffer[] = [];
  private forceLayout!: GPUBindGroupLayout;

  private constructor(readonly device: GPUDevice, readonly model: VoxelModel, readonly settings: RunSettings) {
    this.f16 = settings.precision !== 'f32' && device.features.has('shader-f16');
    this.nu = (settings.U * model.N) / settings.Re;
    this.tau0 = Math.max(tau0For(settings.U, model.N, settings.Re), settings.minTau0 ?? 0);
  }

  static async create(device: GPUDevice, model: VoxelModel, settings: RunSettings): Promise<LbmSolver> {
    const s = new LbmSolver(device, model, settings);
    device.pushErrorScope('validation'); device.pushErrorScope('out-of-memory');
    try { await s.build(); } finally {
      const oom = await device.popErrorScope(), bad = await device.popErrorScope();
      if (oom) { s.dispose(); throw new Error(`Not enough GPU memory: ${oom.message}`); }
      if (bad) { s.dispose(); throw new Error(bad.message); }
    }
    return s;
  }

  private buffer(size: number, usage: number, data?: ArrayBufferView): GPUBuffer {
    const b = this.device.createBuffer({ size: Math.max(16, Math.ceil(size / 4) * 4), usage, mappedAtCreation: !!data });
    if (data) {
      new Uint8Array(b.getMappedRange()).set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
      b.unmap();
    }
    this.owned.push(b);
    return b;
  }

  private async build(): Promise<void> {
    const { device, model, settings } = this, [NX, NY, NZ] = model.dims;
    const bytes = this.f16 ? 2 : 4, plane = NY * NZ;
    const limit = Math.min(settings.maxBinding ?? Infinity, device.limits.maxStorageBufferBindingSize, device.limits.maxBufferSize);
    const maxNx = Math.floor(limit / (SPLIT[0] * bytes * plane)) - 2;
    if (maxNx < 4) throw new Error('This grid is too large for the GPU');
    const count = settings.periodicX ? 1 : Math.ceil(NX / maxNx);
    const pipe = async (code: string, layout: GPUPipelineLayout | 'auto' = 'auto') => device.createComputePipelineAsync(
      { layout, compute: { module: device.createShaderModule({ code }), entryPoint: 'main' } });
    this.forceLayout = device.createBindGroupLayout({ entries: [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform', hasDynamicOffset: true } },
      { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }] });
    const o = { f16: this.f16, periodicX: !!settings.periodicX };
    const [bulk, boundary, forces, halo] = await Promise.all([pipe(bulkKernel(o)), pipe(boundaryKernel(o)),
      pipe(forcesKernel, device.createPipelineLayout({ bindGroupLayouts: [this.forceLayout] })), pipe(haloKernel(this.f16))]);
    this.pipes = { bulk: bulk!, boundary: boundary!, forces: forces!, halo: halo! };
    for (let s = 0; s < count; s++) {
      const from = Math.floor((NX * s) / count), to = Math.floor((NX * (s + 1)) / count);
      this.slabs.push(this.buildSlab(from, to, count));
    }
    for (let s = 0; s + 1 < count; s++) {
      const a = this.slabs[s]!, b = this.slabs[s + 1]!;
      const u = this.buffer(16, GPUBufferUsage.UNIFORM, new Uint32Array([a.nx, b.nx, NY, NZ]));
      this.halos.push([0, 1].map((c) => device.createBindGroup({ layout: halo!.getBindGroupLayout(0), entries: [
        { binding: 0, resource: { buffer: u } },
        ...a.pop[c]!.map((buffer, i) => ({ binding: 1 + i, resource: { buffer } })),
        ...b.pop[c]!.map((buffer, i) => ({ binding: 4 + i, resource: { buffer } }))] })) as [GPUBindGroup, GPUBindGroup]);
    }
    this.reset();
  }

  private buildSlab(from: number, to: number, count: number): Slab {
    const { device, model, settings } = this, [NX, NY, NZ] = model.dims;
    const ghostL = from > 0 ? 1 : 0, ghostR = to < NX ? 1 : 0;
    const x0 = from - ghostL, nx = to - from + ghostL + ghostR, n = nx * NY * NZ, bytes = this.f16 ? 2 : 4;
    const S = GPUBufferUsage.STORAGE, D = GPUBufferUsage.COPY_DST, R = GPUBufferUsage.COPY_SRC;
    const pop = [0, 1].map(() => SPLIT.map((d) => this.buffer(d * bytes * n, S | D | R))) as [GPUBuffer[], GPUBuffer[]];
    let flags = model.flags;
    if (count > 1) {
      flags = new Uint8Array(n);
      for (let r = 0; r < NY * NZ; r++) flags.set(model.flags.subarray(r * NX + x0, r * NX + x0 + nx), r * nx);
    }
    // Keep each part's groups whole within the slab.
    let data = model.boundary;
    if (count > 1) {
      const per: number[][] = Array.from({ length: model.partCount }, () => []);
      for (let o = 0; o < data.length; o += BSTRIDE) {
        const k = data[o]!; if (k === EMPTY) continue;
        const x = k % NX; if (x >= from && x < to) per[data[o + 2]!]!.push(o);
      }
      const rows = per.reduce((a, l) => a + Math.ceil(l.length / GROUP) * GROUP, 0);
      const out = new Uint32Array(rows * BSTRIDE); let at = 0;
      per.forEach((l, part) => {
        for (let j = 0; j < Math.ceil(l.length / GROUP) * GROUP; j++, at++) {
          const o = at * BSTRIDE;
          if (j >= l.length) { out[o] = EMPTY; out[o + 2] = part; continue; }
          out.set(data.subarray(l[j]!, l[j]! + BSTRIDE), o);
          const k = out[o]!, x = k % NX, r = Math.floor(k / NX);
          out[o] = r * nx + x - x0;
        }
      });
      data = out;
    }
    const bcount = data.length / BSTRIDE, groups = bcount / GROUP;
    const groupPart = Uint32Array.from({ length: groups }, (_, g) => data[g * GROUP * BSTRIDE + 2]!);
    const params = [0, 1].map((phase) => {
      const buf = new ArrayBuffer(PARAMS_BYTES), u = new Uint32Array(buf), i = new Int32Array(buf), f = new Float32Array(buf);
      u.set([nx, NY, NZ, n]); i.set([x0, NX], 4); u.set([ghostL, ghostR], 6);
      f.set([settings.U, this.nu, this.tau0, settings.les ? 0.173 * 0.173 : 0, model.N], 8);
      u.set([settings.ground === 'none' ? 0 : settings.ground === 'fixed' ? 1 : 2, settings.wallModel && !settings.gentleStart ? 1 : 0, bcount], 13);
      f.set([...model.refPoint, settings.wind?.alpha ?? 0, settings.wind?.zref ?? 1], 16);
      u.set([phase, groups], 21);
      return this.buffer(PARAMS_BYTES, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, new Uint8Array(buf));
    }) as [GPUBuffer, GPUBuffer];
    const flagBuf = this.buffer(Math.ceil(n / 4) * 4, S, flags);
    const hasB = bcount > 0;
    const boundary = hasB ? this.buffer(data.byteLength, S | R, data) : null;
    const force = hasB ? this.buffer(bcount * FSTRIDE * 4, S | R) : null;
    const entries = (c: number) => [
      { binding: 0, resource: { buffer: params[c]! } },
      ...pop[c]!.map((buffer, i) => ({ binding: 1 + i, resource: { buffer } })),
      ...pop[1 - c]!.map((buffer, i) => ({ binding: 4 + i, resource: { buffer } })),
      { binding: 7, resource: { buffer: flagBuf } }];
    const bulkBind = [0, 1].map((c) => device.createBindGroup({ layout: this.pipes.bulk.getBindGroupLayout(0), entries: entries(c) })) as [GPUBindGroup, GPUBindGroup];
    let boundaryBind: Slab['boundaryBind'] = null, history = null, slots = null, forceBind = null;
    if (boundary && force) {
      boundaryBind = [0, 1].map((c) => device.createBindGroup({ layout: this.pipes.boundary.getBindGroupLayout(0), entries: [
        ...entries(c), { binding: 8, resource: { buffer: boundary } }, { binding: 9, resource: { buffer: force } }] })) as [GPUBindGroup, GPUBindGroup];
      history = this.buffer(HISTORY * groups * FSTRIDE * 4, S | R);
      const s = new Uint32Array(HISTORY * 64);
      for (let h = 0; h < HISTORY; h++) { s[h * 64] = h; s[h * 64 + 1] = groups; }
      slots = this.buffer(s.byteLength, GPUBufferUsage.UNIFORM, s);
      forceBind = device.createBindGroup({ layout: this.forceLayout, entries: [
        { binding: 0, resource: { buffer: slots, size: 16 } }, { binding: 1, resource: { buffer: force } },
        { binding: 2, resource: { buffer: history } }] });
    }
    return { x0, nx, ghostL, ghostR, n, pop, flags: flagBuf, boundary, bcount, boundaryData: data, force, groups, groupPart,
      params, bulkBind, boundaryBind, history, slots, forceBind };
  }

  /** Uniform flow in the air, rest inside solids. */
  reset(): void {
    const [, NY, NZ] = this.model.dims, { U, wind } = this.settings;
    const code = /* wgsl */ `${this.f16 ? 'enable f16;' : ''}
struct I { nx: u32, ny: u32, nz: u32, n: u32, dirs: u32, off: u32, zref: f32, alpha: f32, vals: array<vec4f, 8> };
@group(0) @binding(0) var<uniform> P: I;
@group(0) @binding(1) var<storage, read> flags: array<u32>;
@group(0) @binding(2) var<storage, read_write> d: array<${this.f16 ? 'f16' : 'f32'}>;
@compute @workgroup_size(64, 2, 2) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.nx || id.y >= P.ny || id.z >= P.nz) { return; }
  let k = (id.z*P.ny+id.y)*P.nx+id.x;
  let solid = ((flags[k >> 2u] >> ((k & 3u)*8u)) & 255u) == 1u;
  var s = 1.0; if (P.alpha > 0.0) { s = min(pow((f32(id.z)+0.5)/P.zref, P.alpha), 1.6); }
  for (var i = 0u; i < P.dirs; i++) {
    let c = P.vals[i]; // linear and quadratic parts of feq(0, U)
    d[i*P.n+k] = ${this.f16 ? 'f16(' : '('}select(c.x*s+c.y*s*s, 0.0, solid)${this.f16 ? '*32768.0' : ''});
  }
}`;
    const pipe = this.device.createComputePipeline({ layout: 'auto', compute: { module: this.device.createShaderModule({ code }), entryPoint: 'main' } });
    const enc = this.device.createCommandEncoder(), pass = enc.beginComputePass(), temp: GPUBuffer[] = [];
    pass.setPipeline(pipe);
    for (const s of this.slabs) SPLIT.forEach((dirs, b) => {
      const buf = new ArrayBuffer(160), u = new Uint32Array(buf), f = new Float32Array(buf);
      u.set([s.nx, NY, NZ, s.n, dirs, 0]); f[6] = wind?.zref ?? 1; f[7] = wind?.alpha ?? 0;
      for (let i = 0; i < Q; i++) {
        const [bi, slot] = bufferOf(i); if (bi !== b) continue;
        const plus = feq(i, 0, U, 0, 0), minus = feq(i, 0, -U, 0, 0);
        f[8 + slot * 4] = (plus - minus) / 2; f[9 + slot * 4] = (plus + minus) / 2;
      }
      const ub = this.device.createBuffer({ size: 160, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      this.device.queue.writeBuffer(ub, 0, buf); temp.push(ub);
      for (const c of [0, 1] as const) {
        pass.setBindGroup(0, this.device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [
          { binding: 0, resource: { buffer: ub } }, { binding: 1, resource: { buffer: s.flags } }, { binding: 2, resource: { buffer: s.pop[c][b]! } }] }));
        pass.dispatchWorkgroups(Math.ceil(s.nx / 64), Math.ceil(NY / 2), Math.ceil(NZ / 2));
      }
    });
    pass.end(); this.device.queue.submit([enc.finish()]);
    this.steps = 0;
    this.waiting = !!this.settings.gentleStart && this.settings.wallModel;
    if (this.settings.gentleStart) this.setWallModel(false);
  }

  /** Buffers holding the newest state. */
  get current(): 0 | 1 { return (this.steps & 1) as 0 | 1; }

  private encodeStep(pass: GPUComputePassEncoder, c: 0 | 1): void {
    const [, NY, NZ] = this.model.dims;
    pass.setPipeline(this.pipes.bulk);
    for (const s of this.slabs) { pass.setBindGroup(0, s.bulkBind[c]); pass.dispatchWorkgroups(...lineGroups(s.n)); }
    pass.setPipeline(this.pipes.boundary);
    for (const s of this.slabs) if (s.boundaryBind) {
      const g = Math.ceil(s.bcount / 64), rows = Math.ceil(g / 65535);
      pass.setBindGroup(0, s.boundaryBind[c]); pass.dispatchWorkgroups(rows > 1 ? 65535 : g, rows);
    }
    if (this.halos.length) {
      pass.setPipeline(this.pipes.halo);
      for (const h of this.halos) { pass.setBindGroup(0, h[1 - c]!); pass.dispatchWorkgroups(Math.ceil(NY / 16), Math.ceil(NZ / 4)); }
    }
  }

  /** One step with no force sampling. Only for tests that compare single steps. */
  singleStep(): void {
    const enc = this.device.createCommandEncoder(), pass = enc.beginComputePass();
    this.encodeStep(pass, this.current); pass.end();
    this.device.queue.submit([enc.finish()]); this.steps++;
  }

  private waiting = false;
  private setWallModel(on: boolean): void {
    for (const s of this.slabs) for (const p of s.params) this.device.queue.writeBuffer(p, 14 * 4, new Uint32Array([on ? 1 : 0]));
  }

  private delivered: Promise<void> = Promise.resolve();
  /**
   * Queues one slice of `pairs` pairs of steps and resolves when its forces have been read back. The work is submitted
   * before the first wait, so a second slice may be queued behind the first. Forces are always delivered in order.
   */
  slice(pairs: number): Promise<void> { const p = this.queue(pairs, this.delivered); this.delivered = p; return p; }
  private async queue(pairs: number, before: Promise<void>): Promise<void> {
    if (this.steps & 1) throw new Error('Slices must start on an even step');
    pairs = Math.max(1, Math.min(HISTORY, pairs));
    if (this.waiting && this.steps >= this.model.N / this.settings.U) { this.waiting = false; this.setWallModel(true); }
    const { device } = this, enc = device.createCommandEncoder(), first = this.steps;
    const pass = enc.beginComputePass();
    for (let p = 0; p < pairs; p++) {
      this.encodeStep(pass, 0); this.encodeStep(pass, 1);
      pass.setPipeline(this.pipes.forces);
      for (const s of this.slabs) if (s.forceBind) { pass.setBindGroup(0, s.forceBind, [p * 256]); pass.dispatchWorkgroups(Math.ceil(s.groups / 16)); }
      this.afterPair?.(pass, first + 2 * p + 2);
    }
    pass.end();
    const active = this.slabs.filter((s) => s.history);
    const size = active.reduce((a, s) => a + pairs * s.groups * FSTRIDE * 4, 0);
    let read: GPUBuffer | null = null;
    if (size) {
      const at = this.staging.findIndex((b) => b.size >= size);
      read = at >= 0 ? this.staging.splice(at, 1)[0]! : device.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      let o = 0;
      for (const s of active) { const b = pairs * s.groups * FSTRIDE * 4; enc.copyBufferToBuffer(s.history!, 0, read, o, b); o += b; }
    }
    device.queue.submit([enc.finish()]);
    this.steps += 2 * pairs;
    if (!read) { await device.queue.onSubmittedWorkDone(); return; }
    await read.mapAsync(GPUMapMode.READ, 0, size);
    const data = new Float32Array(read.getMappedRange(0, size).slice(0));
    read.unmap();
    if (this.staging.length < 3) this.staging.push(read); else read.destroy();
    await before;
    if (this.onForces) for (let p = 0; p < pairs; p++) this.onForces(this.reduce(data, active, pairs, p, first + 2 * p + 2));
  }

  /** Adds the partial sums in double precision. */
  private reduce(data: Float32Array, active: Slab[], pairs: number, p: number, step: number): ForceSample {
    const zero = (part: number): PartForces => ({ part, force: [0, 0, 0], moment: [0, 0, 0], pressure: [0, 0, 0] });
    const parts = Array.from({ length: this.model.partCount }, (_, i) => zero(i)), total = zero(-1);
    let o = 0;
    for (const s of active) {
      for (let g = 0; g < s.groups; g++) {
        const at = o + (p * s.groups + g) * FSTRIDE, t = parts[s.groupPart[g]!]!;
        for (let a = 0; a < 3; a++) {
          t.force[a]! += data[at + a]!; t.moment[a]! += data[at + 4 + a]!; t.pressure[a]! += data[at + 8 + a]!;
        }
      }
      o += pairs * s.groups * FSTRIDE;
    }
    for (const t of parts) for (let a = 0; a < 3; a++) {
      total.force[a]! += t.force[a]!; total.moment[a]! += t.moment[a]!; total.pressure[a]! += t.pressure[a]!;
    }
    return { step, parts, total };
  }

  /** Reads all populations of the newest state as shifted f32 values, ordered [direction][cell]. */
  async readPopulations(): Promise<Float32Array> {
    const [NX, NY, NZ] = this.model.dims, n = NX * NY * NZ, out = new Float32Array(Q * n);
    for (const s of this.slabs) for (let b = 0; b < 3; b++) {
      const src = s.pop[this.current][b]!;
      const r = this.device.createBuffer({ size: src.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const enc = this.device.createCommandEncoder(); enc.copyBufferToBuffer(src, 0, r, 0, src.size);
      this.device.queue.submit([enc.finish()]); await r.mapAsync(GPUMapMode.READ);
      const raw = r.getMappedRange(), v = this.f16 ? new Float16Array(raw) : new Float32Array(raw), k16 = this.f16 ? 1 / 32768 : 1;
      for (let i = 0; i < Q; i++) {
        const [bi, slot] = bufferOf(i); if (bi !== b) continue;
        for (let row = 0; row < NY * NZ; row++) for (let x = s.ghostL; x < s.nx - s.ghostR; x++)
          out[i * n + row * NX + x + s.x0] = v[slot * s.n + row * s.nx + x]! * k16;
      }
      r.destroy();
    }
    return out;
  }

  /** Writes a full state (as from readPopulations) into the current copy. Single slab only. */
  writePopulations(f: Float32Array): void {
    const s = this.slabs[0]!; if (this.slabs.length > 1) throw new Error('Single slab only');
    for (let b = 0, i = 0; b < 3; b++) for (let slot = 0; slot < SPLIT[b]!; slot++, i++) {
      const part = f.subarray(i * s.n, (i + 1) * s.n);
      const v = this.f16 ? Float16Array.from(part, (x) => x * 32768) : Float32Array.from(part);
      this.device.queue.writeBuffer(s.pop[this.current][b]!, slot * v.byteLength, v as Float32Array<ArrayBuffer>);
    }
  }

  /** Bytes of GPU memory held by the solver itself. */
  get memory(): number { return this.owned.reduce((a, b) => a + b.size, 0); }

  dispose(): void { for (const b of [...this.owned, ...this.staging]) b.destroy(); this.owned = []; this.staging = []; }
}
