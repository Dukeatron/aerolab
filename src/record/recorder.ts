// Running statistics on the GPU (SPEC 7.6): the whole tunnel at half resolution, a box around the object at full
// resolution, every boundary cell, pressure histories on the surface, and probes. Everything works on pairs of states.
import { bufferOf, C, W } from '../solver/lattice';
import type { LbmSolver } from '../solver/lbm';
import { BSTRIDE, EMPTY, FSTRIDE } from '../solver/types';

/** Steps between samples of the statistics. */
export const SAMPLE_EVERY = 10;
export const MAX_TAPS = 2048;
export const MAX_PROBES = 256;
/** Channels of the volume statistics: means, then mean products. Velocity in units of U, pressure as Cp. */
export const VOLUME = ['u', 'v', 'w', 'p', 'uu', 'vv', 'ww', 'pp', 'uv', 'uw', 'vw', 'ppp'] as const;
/** Channels of the surface statistics. Forces in lattice units; shear as us^2; slip in lattice speed. */
export const SURFACE = ['p', 'pp', 'pmin', 'pmax', 'fx', 'fy', 'fz', 'shear', 'px', 'py', 'pz', 'slip'] as const;

export interface Region { min: [number, number, number]; size: [number, number, number]; step: 1 | 2 }
export interface VolumeStats { region: Region; samples: number; /** 12 channels per cell, x fastest. */ data: Float32Array }
export interface SurfaceStats { samples: number; cells: Uint32Array; part: Uint16Array; normal: Float32Array; data: Float32Array }
export interface Series { /** Step of each row. */ steps: Float64Array; count: number; width: number; data: Float32Array }

export class Recorder {
  readonly half: Region; readonly near: Region;
  samples = 0; pairs = 0;
  readonly halfSums: GPUBuffer; readonly nearSums: GPUBuffer; private readonly surf: GPUBuffer[] = []; private readonly tapBuf: GPUBuffer; private readonly probeBuf: GPUBuffer; private readonly probeCells: GPUBuffer;
  /** Push of the moving or fixed ground on the air, summed into one value per cell of the lowest layer. */
  private readonly road: GPUBuffer; private readonly roadPipe: GPUComputePipeline | null = null; private readonly roadBinds: { bind: GPUBindGroup; groups: [number, number] }[] = [];
  readonly tapCells: Uint32Array; readonly probes: { cell: number; from: number; name: string }[] = [];
  private readonly sampleSteps: number[] = []; private readonly owned: GPUBuffer[] = [];
  private readonly volumePipe: GPUComputePipeline; private readonly volumeBinds: { bind: GPUBindGroup; groups: [number, number, number] }[] = [];
  private readonly surfPipe: GPUComputePipeline; private readonly surfBinds: { bind: GPUBindGroup; n: number }[] = [];
  private readonly probePipe: GPUComputePipeline; private readonly probeBinds: GPUBindGroup[] = []; private readonly maxSamples: number; private readonly maxPairs: number;
  private readonly params: GPUBuffer[] = []; private readonly clocks: GPUBuffer; private readonly clockStride = 256;

  constructor(readonly s: LbmSolver, readonly from: number, totalSteps: number) {
    const d = s.device, [NX, NY, NZ] = s.model.dims, N = s.model.N, T = s.f16 ? 'f16' : 'f32', k = s.f16 ? '*3.0517578125e-05' : '', U = s.settings.U;
    this.maxSamples = Math.ceil((totalSteps - from) / SAMPLE_EVERY) + 2; this.maxPairs = totalSteps / 2 + 1;
    const lo = [NX, NY, NZ], hi = [0, 0, 0], b = s.model.boundary;
    for (let o = 0; o < b.length; o += BSTRIDE) { if (b[o] === EMPTY) continue; const c = [b[o]! % NX, Math.floor(b[o]! / NX) % NY, Math.floor(b[o]! / NX / NY)]; for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a]!, c[a]!); hi[a] = Math.max(hi[a]!, c[a]!); } }
    const pad = Math.round(0.25 * N), min = lo.map((v) => Math.max(0, v - pad)) as Region['min'], end = hi.map((v, a) => Math.min([NX, NY, NZ][a]!, v + 1 + pad));
    this.near = { min, size: end.map((v, a) => Math.max(1, v - min[a]!)) as Region['size'], step: 1 }; this.half = { min: [0, 0, 0], size: [NX >> 1, NY >> 1, NZ >> 1], step: 2 };
    const buf = (size: number, usage: number): GPUBuffer => { const q = d.createBuffer({ size: Math.max(16, size), usage }); this.owned.push(q); return q; };
    const S = GPUBufferUsage.STORAGE, R = GPUBufferUsage.COPY_SRC, D = GPUBufferUsage.COPY_DST, cells = (r: Region) => r.size[0] * r.size[1] * r.size[2];
    this.halfSums = buf(cells(this.half) * 48, S | R | D); this.nearSums = buf(cells(this.near) * 48, S | R | D);
    const state = [0, 1].flatMap((c) => [0, 1, 2].map((i) => `@group(0) @binding(${1 + 3 * c + i}) var<storage, read> s${c}${i}: array<${T}>;`)).join('\n');
    const sum = (a: number) => C.map((c, i) => (c[a] ? `${c[a]! > 0 ? '+' : '-'}g${i}` : '')).join('').replace(/^\+/, '');
    // One cell averaged over the two newest states.
    const read = `${state}
@group(0) @binding(7) var<storage, read> flags: array<u32>;
fn cell(x: u32, y: u32, z: u32, nx: u32, ny: u32, n: u32) -> vec4f {
  let k = (z*ny+y)*nx+x; ${C.map((_, i) => { const [q, sl] = bufferOf(i); return `let g${i} = 0.5*(f32(s0${q}[${sl}u*n+k])+f32(s1${q}[${sl}u*n+k]))${k};`; }).join(' ')}
  let d = ${C.map((_, i) => `g${i}`).join('+')}; let r = ${1 / U}/(1.0+d); return vec4f((${sum(0)})*r, (${sum(1)})*r, (${sum(2)})*r, d*${1 / (1.5 * U * U)});
}
fn solid(x: u32, y: u32, z: u32, nx: u32, ny: u32) -> bool { let k = (z*ny+y)*nx+x; return ((flags[k >> 2u] >> ((k & 3u)*8u)) & 255u) == 1u; }`;
    const make = (code: string, layout: GPUPipelineLayout | 'auto' = 'auto') => d.createComputePipeline({ layout, compute: { entryPoint: 'main', module: d.createShaderModule({ code: `${s.f16 ? 'enable f16;' : ''}\n${code}` }) } });
    this.volumePipe = make(`struct P { nx: u32, ny: u32, n: u32, x0: u32, first: u32, last: u32, step: u32, pad: u32, lo: vec4u, size: vec4u };
@group(0) @binding(0) var<uniform> p: P;
${read}
@group(0) @binding(8) var<storage, read_write> acc: array<vec4f>;
@compute @workgroup_size(32, 2, 2) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id >= p.size.xyz)) { return; }
  let X = p.lo.x+p.step*id.x; if (X < p.first || X >= p.last) { return; }
  let x = X-p.x0; let y = p.lo.y+p.step*id.y; let z = p.lo.z+p.step*id.z; var v = vec4f(0.0);
  if (p.step == 1u) { if (solid(x, y, z, p.nx, p.ny)) { return; } v = cell(x, y, z, p.nx, p.ny, p.n); }
  else { var w = 0.0; let x2 = min(x+1u, p.nx-1u); // a diagonal pair of cells stands for the block of eight
    if (!solid(x, y, z, p.nx, p.ny)) { v += cell(x, y, z, p.nx, p.ny, p.n); w += 1.0; }
    if (!solid(x2, y+1u, z+1u, p.nx, p.ny)) { v += cell(x2, y+1u, z+1u, p.nx, p.ny, p.n); w += 1.0; }
    if (w == 0.0) { return; } v /= w; }
  let o = ((id.z*p.size.y+id.y)*p.size.x+id.x)*3u;
  acc[o] += v; acc[o+1u] += v*v; acc[o+2u] += vec4f(v.x*v.y, v.x*v.z, v.y*v.z, v.w*v.w*v.w);
}`);
    for (const r of [this.half, this.near]) for (const b2 of s.slabs) {
      const u = buf(64, GPUBufferUsage.UNIFORM | D); this.params.push(u); d.queue.writeBuffer(u, 0, new Uint32Array([b2.nx, NY, b2.n, b2.x0, b2.x0 + b2.ghostL, b2.x0 + b2.nx - b2.ghostR, r.step, 0, ...r.min, 0, ...r.size, 0]));
      this.volumeBinds.push({ groups: [Math.ceil(r.size[0] / 32), Math.ceil(r.size[1] / 2), Math.ceil(r.size[2] / 2)], bind: d.createBindGroup({ layout: this.volumePipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: u } },
        ...[...b2.pop[0]!, ...b2.pop[1]!].map((buffer, i) => ({ binding: 1 + i, resource: { buffer } })), { binding: 7, resource: { buffer: b2.flags } }, { binding: 8, resource: { buffer: r === this.half ? this.halfSums : this.nearSums } }] }) });
    }
    this.road = buf(NX * NY * 4, S | R | D);
    if (s.settings.ground !== 'none') {
      const down = C.flatMap((c, i) => (c[2] === -1 && c[0] !== 0 ? [i] : [])), wall = s.settings.ground === 'moving' ? U : 0;
      // Half-way bounce-back returns f - 6 w (c.u) for every population sent down, so the ground hands over 6 w u - 2 cx f along x.
      const pipe = this.roadPipe = make(`struct P { nx: u32, ny: u32, n: u32, x0: u32, first: u32, last: u32, step: u32, pad: u32, lo: vec4u, size: vec4u };
@group(0) @binding(0) var<uniform> p: P;
${read.slice(0, read.indexOf('fn cell'))}
${read.slice(read.indexOf('fn solid'))}
@group(0) @binding(8) var<storage, read_write> acc: array<f32>;
@compute @workgroup_size(64, 4) fn main(@builtin(global_invocation_id) id: vec3u) {
  _ = s00[0]; _ = s10[0]; let x = id.x; let X = x+p.x0; if (x >= p.nx || id.y >= p.ny || X < p.first || X >= p.last || solid(x, id.y, 0u, p.nx, p.ny)) { return; } let k = id.y*p.nx+x; var f = 0.0;
  ${down.map((i) => { const [q, sl] = bufferOf(i); return `f += ${6 * W[i]! * wall}-${2 * C[i]![0]!}.0*0.5*(f32(s0${q}[${sl}u*p.n+k])+f32(s1${q}[${sl}u*p.n+k]))${k};`; }).join('\n  ')}
  acc[id.y*${NX}u+X] += f;
}`);
      this.volumeBinds.slice(0, s.slabs.length).forEach((_, i) => { const b2 = s.slabs[i]!; this.roadBinds.push({ groups: [Math.ceil(b2.nx / 64), Math.ceil(NY / 4)], bind: d.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: this.params[i]! } }, ...[...b2.pop[0]!, ...b2.pop[1]!].map((buffer, q) => ({ binding: 1 + q, resource: { buffer } })), { binding: 7, resource: { buffer: b2.flags } }, { binding: 8, resource: { buffer: this.road } }] }) }); });
    }
    // Surface. A clock tells the shader which sample or pair it is on; slots are bound with an offset.
    const rows = Math.max(this.maxSamples, this.maxPairs), clock = new Uint32Array((rows * this.clockStride) / 4); for (let i = 0; i < rows; i++) clock[(i * this.clockStride) / 4] = i;
    this.clocks = buf(clock.byteLength, GPUBufferUsage.UNIFORM | D); d.queue.writeBuffer(this.clocks, 0, clock);
    const layout = (n: number, write: number[]) => d.createBindGroupLayout({ entries: Array.from({ length: n }, (_, binding) => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: binding === 0 ? { type: 'uniform' as const, hasDynamicOffset: true } : { type: write.includes(binding) ? 'storage' as const : 'read-only-storage' as const } })) });
    const list: number[] = []; for (const b2 of s.slabs) for (let r = 0; r < b2.bcount; r++) if (b2.boundaryData[r * BSTRIDE] !== EMPTY) list.push(0);
    const every = Math.max(1, Math.ceil(list.length / MAX_TAPS)); let seen = 0, tap = 0; const tapIds: number[] = [];
    this.tapBuf = buf(this.maxSamples * MAX_TAPS * 4, S | R);
    const surfLayout = layout(5, [3, 4]); this.surfPipe = make(`@group(0) @binding(0) var<uniform> at: vec4u;
@group(0) @binding(1) var<storage, read> F: array<f32>; @group(0) @binding(2) var<storage, read> tapOf: array<u32>;
@group(0) @binding(3) var<storage, read_write> A: array<f32>; @group(0) @binding(4) var<storage, read_write> taps: array<f32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u, @builtin(num_workgroups) nw: vec3u) {
  let c = id.y*nw.x*64u+id.x; if (c >= arrayLength(&tapOf)) { return; } let o = c*${FSTRIDE}u; let cp = F[o+3u]*${0.5 / (1.5 * U * U)};
  A[o] += cp; A[o+1u] += cp*cp; if (at.x == 0u) { A[o+2u] = cp; A[o+3u] = cp; } else { A[o+2u] = min(A[o+2u], cp); A[o+3u] = max(A[o+3u], cp); }
  A[o+4u] += 0.5*F[o]; A[o+5u] += 0.5*F[o+1u]; A[o+6u] += 0.5*F[o+2u]; A[o+7u] += 0.5*F[o+7u];
  A[o+8u] += 0.5*F[o+8u]; A[o+9u] += 0.5*F[o+9u]; A[o+10u] += 0.5*F[o+10u]; A[o+11u] += 0.5*F[o+11u];
  if (tapOf[c] != 0xffffffffu) { taps[at.x*${MAX_TAPS}u+tapOf[c]] = cp; }
}`, d.createPipelineLayout({ bindGroupLayouts: [surfLayout] }));
    for (const b2 of s.slabs) {
      if (!b2.force) continue; const ids = new Uint32Array(b2.bcount).fill(EMPTY);
      for (let r = 0; r < b2.bcount; r++) { const c = b2.boundaryData[r * BSTRIDE]!; if (c === EMPTY || seen++ % every) continue; ids[r] = tap++; tapIds.push(Math.floor(c / b2.nx) * NX + (c % b2.nx) + b2.x0); }
      const idBuf = buf(ids.byteLength, S | D), a = buf(b2.bcount * FSTRIDE * 4, S | R); d.queue.writeBuffer(idBuf, 0, ids); this.surf.push(a);
      this.surfBinds.push({ n: b2.bcount, bind: d.createBindGroup({ layout: surfLayout, entries: [{ binding: 0, resource: { buffer: this.clocks, size: 16 } }, ...[b2.force, idBuf, a, this.tapBuf].map((buffer, i) => ({ binding: 1 + i, resource: { buffer } }))] }) });
    }
    this.tapCells = Uint32Array.from(tapIds);
    // Probes: every pair of steps.
    this.probeCells = buf(MAX_PROBES * 4, S | D); d.queue.writeBuffer(this.probeCells, 0, new Uint32Array(MAX_PROBES).fill(EMPTY)); this.probeBuf = buf(this.maxPairs * MAX_PROBES * 16, S | R);
    const probeLayout = layout(10, [9]); this.probePipe = make(`@group(0) @binding(0) var<uniform> at: vec4u;
${read}
@group(0) @binding(8) var<storage, read> where_: array<u32>; @group(0) @binding(9) var<storage, read_write> out: array<vec4f>;
override x0: u32; override nx: u32; override first: u32; override last: u32;
@compute @workgroup_size(${MAX_PROBES}) fn main(@builtin(global_invocation_id) id: vec3u) {
  let k = where_[id.x]; if (k == 0xffffffffu) { return; } let X = k%${NX}u; if (X < first || X >= last) { return; }
  out[at.x*${MAX_PROBES}u+id.x] = cell(X-x0, (k/${NX}u)%${NY}u, k/${NX * NY}u, nx, ${NY}u, nx*${NY * NZ}u);
}`.replace(/override (\w+): u32;/g, (_, n: string) => `const ${n} = ${{ x0: s.slabs[0]!.x0, nx: s.slabs[0]!.nx, first: 0, last: NX }[n as 'x0']}u;`), d.createPipelineLayout({ bindGroupLayouts: [probeLayout] }));
    if (s.slabs.length === 1) { const b2 = s.slabs[0]!; this.probeBinds.push(d.createBindGroup({ layout: probeLayout, entries: [{ binding: 0, resource: { buffer: this.clocks, size: 16 } }, ...[...b2.pop[0]!, ...b2.pop[1]!, b2.flags, this.probeCells, this.probeBuf].map((buffer, i) => ({ binding: 1 + i, resource: { buffer } }))] })); }
  }

  /** Adds a probe at a cell. False when the cell is solid, or all probes are used, or the grid needed several slabs. */
  addProbe(x: number, y: number, z: number, name: string): boolean {
    const [NX, NY, NZ] = this.s.model.dims, X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
    if (!this.probeBinds.length || this.probes.length >= MAX_PROBES || X < 1 || Y < 0 || Z < 0 || X >= NX - 1 || Y >= NY || Z >= NZ) return false;
    const k = (Z * NY + Y) * NX + X; if (this.s.model.flags[k] === 1) return false;
    this.s.device.queue.writeBuffer(this.probeCells, this.probes.length * 4, new Uint32Array([k])); this.probes.push({ cell: k, from: this.pairs, name }); return true;
  }

  /** Call from the solver's afterPair hook. */
  encode(enc: GPUCommandEncoder, step: number): void {
    const take = step > this.from && (step - this.from) % SAMPLE_EVERY === 0 && this.samples < this.maxSamples, p = enc.beginComputePass();
    if (this.pairs < this.maxPairs) { for (const b of this.probeBinds) { p.setPipeline(this.probePipe); p.setBindGroup(0, b, [this.pairs * this.clockStride]); p.dispatchWorkgroups(1); } this.pairs++; }
    if (take) {
      p.setPipeline(this.volumePipe); for (const v of this.volumeBinds) { p.setBindGroup(0, v.bind); p.dispatchWorkgroups(...v.groups); }
      p.setPipeline(this.surfPipe); for (const v of this.surfBinds) { const g = Math.ceil(v.n / 64), rows = Math.ceil(g / 65535); p.setBindGroup(0, v.bind, [this.samples * this.clockStride]); p.dispatchWorkgroups(rows > 1 ? 65535 : g, rows); }
      if (this.roadPipe) { p.setPipeline(this.roadPipe); for (const v of this.roadBinds) { p.setBindGroup(0, v.bind); p.dispatchWorkgroups(...v.groups); } }
      this.samples++; this.sampleSteps.push(step);
    }
    p.end();
  }

  private async read(b: GPUBuffer, bytes = b.size): Promise<Float32Array> {
    const d = this.s.device, r = d.createBuffer({ size: bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }), e = d.createCommandEncoder();
    e.copyBufferToBuffer(b, 0, r, 0, bytes); d.queue.submit([e.finish()]); await r.mapAsync(GPUMapMode.READ); const v = new Float32Array(r.getMappedRange().slice(0)); r.destroy(); return v;
  }
  async volume(which: 'half' | 'near'): Promise<VolumeStats> {
    const data = await this.read(which === 'half' ? this.halfSums : this.nearSums), k = 1 / Math.max(1, this.samples); for (let i = 0; i < data.length; i++) data[i]! *= k;
    return { region: this[which], samples: this.samples, data };
  }
  /** Mean push of the ground on the air along x, for each column of cells across the tunnel. Lattice units. */
  async ground(): Promise<Float32Array> { const [NX, NY] = this.s.model.dims, a = await this.read(this.road), o = new Float32Array(NX), k = 1 / Math.max(1, this.samples); for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) o[x]! += a[y * NX + x]! * k; return o; }
  async surface(): Promise<SurfaceStats> {
    const NX = this.s.model.dims[0], cells: number[] = [], part: number[] = [], normal: number[] = [], rows: Float32Array[] = [], k = 1 / Math.max(1, this.samples); let j = 0;
    for (const b of this.s.slabs) {
      if (!b.force) continue; const a = await this.read(this.surf[j++]!), f = new Float32Array(b.boundaryData.buffer, b.boundaryData.byteOffset, b.boundaryData.length);
      for (let r = 0; r < b.bcount; r++) {
        const o = r * BSTRIDE, c = b.boundaryData[o]!; if (c === EMPTY) continue;
        cells.push(Math.floor(c / b.nx) * NX + (c % b.nx) + b.x0); part.push(b.boundaryData[o + 2]!); normal.push(f[o + 3]!, f[o + 4]!, f[o + 5]!);
        const v = a.slice(r * FSTRIDE, (r + 1) * FSTRIDE); for (let i = 0; i < 12; i++) if (i !== 2 && i !== 3) v[i]! *= k; rows.push(v);
      }
    }
    const data = new Float32Array(rows.length * 12); rows.forEach((v, i) => data.set(v, i * 12));
    return { samples: this.samples, cells: Uint32Array.from(cells), part: Uint16Array.from(part), normal: Float32Array.from(normal), data };
  }
  async taps(): Promise<Series> {
    const w = this.tapCells.length, raw = this.samples ? await this.read(this.tapBuf, this.samples * MAX_TAPS * 4) : new Float32Array(), data = new Float32Array(this.samples * w);
    for (let r = 0; r < this.samples; r++) data.set(raw.subarray(r * MAX_TAPS, r * MAX_TAPS + w), r * w); return { steps: Float64Array.from(this.sampleSteps), count: this.samples, width: w, data };
  }
  /** Four values per probe per row: velocity / U and Cp. */
  async probeSeries(): Promise<Series> {
    const w = this.probes.length * 4, n = w ? this.pairs : 0, raw = n ? await this.read(this.probeBuf, n * MAX_PROBES * 16) : new Float32Array(), data = new Float32Array(n * w);
    for (let r = 0; r < n; r++) data.set(raw.subarray(r * MAX_PROBES * 4, r * MAX_PROBES * 4 + w), r * w); return { steps: Float64Array.from({ length: n }, (_, i) => 2 * (i + 1)), count: n, width: w, data };
  }
  dispose(): void { for (const b of this.owned) b.destroy(); }
}
