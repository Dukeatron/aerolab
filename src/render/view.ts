// Draws the object, the ground, and the air. Reads the solver's textures directly: nothing is copied through the CPU.
import { OrbitCamera } from './camera';
import type { FlowField } from './field';
import { RANGE, rgb, type Scale, SCENE, stops } from './theme';

export interface Look { view: 'air' | 'slice'; axis: 0 | 1 | 2; /** 0 to 1 across the tunnel. */ at: number; scale: Scale; average: boolean; dark: boolean; particles: number }
export interface FlowPlace { cell: number; shift: readonly [number, number, number]; dims: readonly [number, number, number]; ground: 'moving' | 'fixed' | 'none' }

const HEAD = /* wgsl */ `
struct G { vp: mat4x4f, eye: vec3f, h: f32, shift: vec3f, time: f32, dims: vec3f, axis: u32, size: vec3f, at: f32,
  body: vec3f, isPressure: u32, line: vec3f, moving: f32, view: vec2f, range: vec2f, step: f32, pixel: f32, hasFlow: f32, frame: f32, ramp: array<vec4f, 5>, sealed: vec4f, wheel: vec4f };
@group(0) @binding(0) var<uniform> g: G;
fn ramp(t: f32) -> vec3f { let s = clamp(t, 0.0, 1.0)*4.0; let i = u32(min(s, 3.0)); return mix(g.ramp[i].rgb, g.ramp[i+1u].rgb, s-f32(i)); }
fn world(c: vec3f) -> vec3f { return (c-g.shift)*g.h; }
`;
const MODEL = HEAD + /* wgsl */ `
struct V { @builtin(position) p: vec4f, @location(0) w: vec3f };
@vertex fn vs(@location(0) p: vec3f) -> V { return V(g.vp*vec4f(p, 1.0), p); }
@fragment fn fs(v: V) -> @location(0) vec4f {
  var n = normalize(cross(dpdx(v.w), dpdy(v.w))); let e = normalize(g.eye-v.w); if (dot(n, e) < 0.0) { n = -n; }
  let key = max(dot(n, normalize(vec3f(-0.5, -0.45, 0.8))), 0.0);
  return vec4f(g.body*(0.34+0.2*(n.z*0.5+0.5)+0.55*key+0.1*max(dot(n, e), 0.0)), 1.0);
}`;
const MARK = (color: string) => HEAD + /* wgsl */ `
@vertex fn vs(@location(0) p: vec3f) -> @builtin(position) vec4f { return g.vp*vec4f(p, 1.0); }
@fragment fn fs() -> @location(0) vec4f { return vec4f(${color}, 0.55); }`;
const CELLS = HEAD + /* wgsl */ `
@group(0) @binding(1) var<storage, read> cells: array<u32>;
struct V { @builtin(position) p: vec4f, @location(0) w: vec3f };
@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> V {
  let k = cells[n]; let d = vec3u(g.dims); let c = vec3f(vec3u(k%d.x, (k/d.x)%d.y, k/(d.x*d.y)));
  let face = i/6u; let q = array<vec2f, 6>(vec2f(0, 0), vec2f(1, 0), vec2f(0, 1), vec2f(0, 1), vec2f(1, 0), vec2f(1, 1))[i%6u]; let s = f32(face & 1u);
  var o = vec3f(s, q); if (face/2u == 1u) { o = vec3f(q.x, s, q.y); } else if (face/2u == 2u) { o = vec3f(q, s); }
  let w = world(c+o); return V(g.vp*vec4f(w, 1.0), w);
}
@fragment fn fs(v: V) -> @location(0) vec4f { let n = normalize(cross(dpdx(v.w), dpdy(v.w))); return vec4f(g.sealed.rgb*(0.75+0.25*abs(n.z)), 1.0); }`;
const GROUND = HEAD + /* wgsl */ `
struct V { @builtin(position) p: vec4f, @location(0) w: vec3f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
  let q = vec2f(f32(i & 1u), f32(i >> 1u)); let w = world(vec3f(q*g.dims.xy, 0.0)); return V(g.vp*vec4f(w, 1.0), w);
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let s = max(max(g.size.x, g.size.y), g.size.z)*0.25; let c = vec2f(v.w.x-g.moving*g.time*s*3.0, v.w.y)/s;
  let d = abs(fract(c-0.5)-0.5)/fwidth(c); let l = 1.0-min(min(d.x, d.y), 1.0);
  let r = length((v.w.xy-g.size.xy*0.5)/(s*8.0)); return vec4f(g.line, l*max(0.0, 1.0-r*r)*0.9);
}`;
const FLOW = `@group(1) @binding(0) var flow: texture_3d<f32>; @group(1) @binding(1) var air: texture_3d<f32>; @group(1) @binding(2) var samp: sampler;\n`;
const SLICE = HEAD + FLOW + /* wgsl */ `
struct V { @builtin(position) p: vec4f, @location(0) t: vec3f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
  let a = f32(i & 1u); let b = f32(i >> 1u); var t = vec3f(g.at, a, b);
  if (g.axis == 1u) { t = vec3f(a, g.at, b); } else if (g.axis == 2u) { t = vec3f(a, b, g.at); }
  return V(g.vp*vec4f(world(t*g.dims), 1.0), t);
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let s = textureSample(flow, samp, v.t); let solid = textureSample(air, samp, v.t).r; if (solid < 0.5) { discard; }
  let x = select(length(s.rgb)/solid, s.a/solid, g.isPressure == 1u);
  return vec4f(ramp((x-g.range.x)/(g.range.y-g.range.x)), 1.0);
}`;
const MOVE = HEAD + /* wgsl */ `
struct Dot { p: vec3f, age: f32, v: vec3f, seed: f32 };
@group(0) @binding(1) var<storage, read_write> dots: array<Dot>;
@group(1) @binding(0) var flow: texture_3d<f32>; @group(1) @binding(1) var air: texture_3d<f32>; @group(1) @binding(2) var samp: sampler;
fn hash(n: u32) -> f32 { var x = n*747796405u+2891336453u; x = ((x >> ((x >> 28u)+4u)) ^ x)*277803737u; return f32((x >> 22u) ^ x)/4294967295.0; }
fn vel(p: vec3f) -> vec3f { return textureSampleLevel(flow, samp, p/g.dims, 0.0).rgb; }
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= arrayLength(&dots)) { return; }
  var d = dots[id.x]; let v0 = vel(d.p); let v1 = vel(d.p+0.5*g.step*v0); d.p += g.step*v1; d.v = v1; d.age += 1.0;
  let out = any(d.p < vec3f(0.0)) || any(d.p > g.dims) || textureSampleLevel(air, samp, d.p/g.dims, 0.0).r < 0.6;
  if (d.age < 1.0 || out || dot(v1, v1) < 0.0004 || d.age > 600.0) {
    let k = id.x*4u+u32(g.frame)*7919u; let S = max(max(g.size.x, g.size.y), g.size.z)/g.h; let lo = g.shift-vec3f(0.0, 0.25*S, 0.15*S); let hi = g.shift+g.size/g.h+vec3f(0.0, 0.25*S, 0.25*S);
    let first = d.age < 1.0 && !out; // spread through the tunnel at first, then feed from upstream
    d.p = vec3f(select(hash(k)*0.12, hash(k), first)*g.dims.x, mix(lo.y, hi.y, hash(k+1u)), clamp(mix(lo.z, hi.z, hash(k+2u)), 0.5, g.dims.z-0.5)); d.v = vec3f(0.0); d.age = 1.0+hash(k+3u)*20.0;
  }
  dots[id.x] = d;
}`;
const DOTS = HEAD + /* wgsl */ `
struct Dot { p: vec3f, age: f32, v: vec3f, seed: f32 };
@group(0) @binding(1) var<storage, read> dots: array<Dot>;
struct V { @builtin(position) p: vec4f, @location(0) c: vec3f, @location(1) a: f32 };
@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> V {
  let d = dots[n]; let a = g.vp*vec4f(world(d.p), 1.0); let b = g.vp*vec4f(world(d.p-d.v*g.step*5.0), 1.0);
  let along = (a.xy/a.w-b.xy/b.w)*g.view; let l = max(length(along), 1e-4); let side = vec2f(-along.y, along.x)/l*g.pixel*0.8/g.view*2.0;
  let end = i >> 1u; let s = f32(i & 1u)*2.0-1.0; var q = select(b, a, end == 1u); q = vec4f(q.xy+side*s*0.5*q.w, q.zw);
  if (a.w <= 0.0 || b.w <= 0.0 || dot(d.v, d.v) == 0.0) { q = vec4f(2.0, 2.0, 2.0, 1.0); }
  return V(q, ramp((length(d.v)-g.range.x)/(g.range.y-g.range.x)), select(0.0, 1.0, end == 1u)*min(d.age/12.0, 1.0)*mix(0.1, 0.8, smoothstep(0.03, 0.3, abs(length(d.v)-1.0)))); // undisturbed air stays faint
}
@fragment fn fs(v: V) -> @location(0) vec4f { return vec4f(v.c, v.a); }`;

export class View {
  readonly camera: OrbitCamera;
  private readonly ctx: GPUCanvasContext; private readonly uniform: GPUBuffer; private readonly samp: GPUSampler; private readonly format: GPUTextureFormat;
  private readonly pipe: Record<'model' | 'ground' | 'slice' | 'dots' | 'cells' | 'wheel', GPURenderPipeline>; private readonly move: GPUComputePipeline;
  private readonly groups: Record<'model' | 'ground' | 'slice' | 'wheel', GPUBindGroup>;
  private dots: { buf: GPUBuffer; n: number; move: GPUBindGroup; draw: GPUBindGroup } | null = null;
  private mesh: { pos: GPUBuffer; idx: GPUBuffer; n: number } | null = null; private size: number[] = [1, 1, 1];
  private flow: { f: FlowField; at: FlowPlace; live: Record<'slice' | 'move', GPUBindGroup>; mean: Record<'slice' | 'move', GPUBindGroup> } | null = null;
  private sealed: { buf: GPUBuffer; n: number; bind: GPUBindGroup } | null = null; private wheel: { pos: GPUBuffer; n: number } | null = null;
  private color: GPUTexture | null = null; private depth: GPUTexture | null = null; private frames = 0; private readonly t0 = performance.now();
  /** Share of full Retina resolution. Lowered when frames are slow. */
  quality = 1;
  constructor(private readonly d: GPUDevice, private readonly canvas: HTMLCanvasElement) {
    this.camera = new OrbitCamera(canvas); this.ctx = canvas.getContext('webgpu')!; this.format = navigator.gpu.getPreferredCanvasFormat();
    this.ctx.configure({ device: d, format: this.format, alphaMode: 'opaque', usage: GPUTextureUsage.RENDER_ATTACHMENT });
    this.uniform = d.createBuffer({ size: 320, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.samp = d.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    const blend: GPUBlendState = { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } };
    const make = (code: string, o: { buffers?: GPUVertexBufferLayout[]; blend?: boolean; strip?: boolean; write?: boolean }) => { const module = d.createShaderModule({ code }); return d.createRenderPipeline({ layout: 'auto',
      vertex: { module, buffers: o.buffers }, fragment: { module, targets: [{ format: this.format, ...(o.blend ? { blend } : {}) }] },
      primitive: { topology: o.strip ? 'triangle-strip' : 'triangle-list' }, depthStencil: { format: 'depth32float', depthCompare: 'less', depthWriteEnabled: o.write ?? false }, multisample: { count: 4 } }); };
    this.pipe = { model: make(MODEL, { buffers: [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }], write: true }), ground: make(GROUND, { strip: true, blend: true }), cells: make(CELLS, { write: true }), wheel: make(MARK('g.wheel.rgb'), { buffers: [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }], blend: true }), slice: make(SLICE, { strip: true, write: true }), dots: make(DOTS, { strip: true, blend: true }) };
    this.move = d.createComputePipeline({ layout: 'auto', compute: { module: d.createShaderModule({ code: MOVE }) } });
    const u = (p: GPURenderPipeline) => d.createBindGroup({ layout: p.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: this.uniform } }] });
    this.groups = { model: u(this.pipe.model), ground: u(this.pipe.ground), slice: u(this.pipe.slice), wheel: u(this.pipe.wheel) };
  }
  setShape(positions: Float32Array, index: Uint32Array, size: readonly number[], reframe: boolean): void {
    this.mesh?.pos.destroy(); this.mesh?.idx.destroy();
    const b = (a: Float32Array | Uint32Array, usage: number) => { const q = this.d.createBuffer({ size: Math.max(12, a.byteLength), usage: usage | GPUBufferUsage.COPY_DST }); this.d.queue.writeBuffer(q, 0, a as Float32Array<ArrayBuffer>); return q; };
    this.mesh = { pos: b(positions, GPUBufferUsage.VERTEX), idx: b(index, GPUBufferUsage.INDEX), n: index.length }; this.size = [...size]; if (reframe) this.camera.frame(size);
  }
  /** Cells the voxelizer closed, drawn orange. */
  setSealed(cells: Uint32Array | null): void {
    this.sealed?.buf.destroy(); this.sealed = null; if (!cells?.length) return; const buf = this.d.createBuffer({ size: cells.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    this.d.queue.writeBuffer(buf, 0, cells as Uint32Array<ArrayBuffer>); this.sealed = { buf, n: cells.length, bind: this.d.createBindGroup({ layout: this.pipe.cells.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: this.uniform } }, { binding: 1, resource: { buffer: buf } }] }) };
  }
  /** Triangle corners in metres marking wheels chosen by position. */
  setWheels(p: Float32Array): void {
    this.wheel?.pos.destroy(); this.wheel = null; if (!p.length) return; const pos = this.d.createBuffer({ size: p.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.d.queue.writeBuffer(pos, 0, p as Float32Array<ArrayBuffer>); this.wheel = { pos, n: p.length / 3 };
  }
  setFlow(f: FlowField | null, at?: FlowPlace): void {
    if (!f || !at) { this.flow = null; return; }
    const g = (t: GPUTexture, l: GPUBindGroupLayout) => this.d.createBindGroup({ layout: l, entries: [{ binding: 0, resource: t.createView() }, { binding: 1, resource: f.air.createView() }, { binding: 2, resource: this.samp }] });
    const both = (t: GPUTexture) => ({ slice: g(t, this.pipe.slice.getBindGroupLayout(1)), move: g(t, this.move.getBindGroupLayout(1)) });
    this.flow = { f, at, live: both(f.live), mean: both(f.mean) }; this.frames = 0;
    this.dots?.buf.destroy(); this.dots = null;
  }
  frame(): void { this.camera.frame(this.size); }
  draw(look: Look, refresh: boolean): void {
    const { d, canvas } = this, r = devicePixelRatio * this.quality, w = Math.max(1, Math.round(canvas.clientWidth * r)), h = Math.max(1, Math.round(canvas.clientHeight * r));
    if (canvas.width !== w || canvas.height !== h || !this.color) {
      canvas.width = w; canvas.height = h; this.color?.destroy(); this.depth?.destroy();
      this.color = d.createTexture({ size: [w, h], sampleCount: 4, format: this.format, usage: GPUTextureUsage.RENDER_ATTACHMENT }); this.depth = d.createTexture({ size: [w, h], sampleCount: 4, format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT });
    }
    this.camera.update(w / h);
    const c = SCENE[look.dark ? 'dark' : 'light'], a = new ArrayBuffer(320), f = new Float32Array(a), u = new Uint32Array(a), p = this.flow, dims = p?.at.dims ?? [1, 1, 1], scale: Scale = look.view === 'air' ? 'speed' : look.scale;
    f.set(this.camera.matrix.elements); f.set([...this.camera.eye.toArray(), p?.at.cell ?? 1], 16); f.set([...(p?.at.shift ?? [0, 0, 0]), (performance.now() - this.t0) / 1000], 20);
    f.set(dims, 24); u[27] = look.axis; f.set([...this.size, look.at], 28); f.set(rgb(c.body), 32); u[35] = scale === 'pressure' ? 1 : 0; f.set([...rgb(c.line), p?.at.ground === 'moving' ? 1 : 0], 36);
    f.set([w, h, ...RANGE[scale], dims[0]! / 300, devicePixelRatio * 1.6 * this.quality, p ? 1 : 0, this.frames++], 40); stops(scale, look.dark).forEach((s, i) => f.set([...rgb(s), 1], 48 + 4 * i)); f.set(rgb(c.sealed), 68); f.set(rgb(c.wheel), 72);
    d.queue.writeBuffer(this.uniform, 0, a);
    const enc = d.createCommandEncoder(), src = p && (look.average && p.f.samples ? p.mean : p.live);
    if (p && refresh) { p.f.updateLive(enc); p.f.updateMean(enc); }
    if (p && src && look.view === 'air') {
      if (this.dots?.n !== look.particles) {
        this.dots?.buf.destroy(); const buf = d.createBuffer({ size: look.particles * 32, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        const init = new Float32Array(look.particles * 8); for (let i = 0; i < look.particles; i++) { init[8 * i] = init[8 * i + 1] = init[8 * i + 2] = 1; init[8 * i + 3] = -1; } d.queue.writeBuffer(buf, 0, init);
        const e = [{ binding: 0, resource: { buffer: this.uniform } }, { binding: 1, resource: { buffer: buf } }];
        this.dots = { buf, n: look.particles, move: d.createBindGroup({ layout: this.move.getBindGroupLayout(0), entries: e }), draw: d.createBindGroup({ layout: this.pipe.dots.getBindGroupLayout(0), entries: e }) };
      }
      const m = enc.beginComputePass(); m.setPipeline(this.move); m.setBindGroup(0, this.dots.move); m.setBindGroup(1, src.move); m.dispatchWorkgroups(Math.ceil(look.particles / 64)); m.end();
    }
    const [R, G, B] = rgb(c.back), q = enc.beginRenderPass({ colorAttachments: [{ view: this.color.createView(), resolveTarget: this.ctx.getCurrentTexture().createView(), clearValue: [R, G, B, 1], loadOp: 'clear', storeOp: 'discard' }],
      depthStencilAttachment: { view: this.depth!.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' } });
    if (this.mesh) { q.setPipeline(this.pipe.model); q.setBindGroup(0, this.groups.model); q.setVertexBuffer(0, this.mesh.pos); q.setIndexBuffer(this.mesh.idx, 'uint32'); q.drawIndexed(this.mesh.n); }
    if (p && this.sealed) { q.setPipeline(this.pipe.cells); q.setBindGroup(0, this.sealed.bind); q.draw(36, this.sealed.n); }
    if (p && src && look.view === 'slice') { q.setPipeline(this.pipe.slice); q.setBindGroup(0, this.groups.slice); q.setBindGroup(1, src.slice); q.draw(4); }
    if (p && p.at.ground !== 'none') { q.setPipeline(this.pipe.ground); q.setBindGroup(0, this.groups.ground); q.draw(4); }
    if (p && src && look.view === 'air' && this.dots) { q.setPipeline(this.pipe.dots); q.setBindGroup(0, this.dots.draw); q.draw(4, this.dots.n); }
    if (this.wheel) { q.setPipeline(this.pipe.wheel); q.setBindGroup(0, this.groups.wheel); q.setVertexBuffer(0, this.wheel.pos); q.draw(this.wheel.n); }
    q.end(); d.queue.submit([enc.finish()]);
  }
  dispose(): void { this.camera.dispose(); for (const x of [this.mesh?.pos, this.mesh?.idx, this.dots?.buf, this.sealed?.buf, this.wheel?.pos, this.uniform, this.color, this.depth]) x?.destroy(); }
}
