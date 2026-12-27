// Draws the object, the ground, and the air. Reads the solver's textures directly: nothing is copied through the CPU.
import { Vector3 } from 'three';
import { OrbitCamera } from './camera';
import type { FlowSource } from './field';
import { RANGE, rgb, type Scale, SCENE, stops } from './theme';

export type ViewName = 'air' | 'slice' | 'surface' | 'vortices' | 'wake' | 'iso';
/** A field from the catalogue painted on the slice or the object. `lo` and `hi` are in stored units; `k` turns them into `unit`. */
export interface Custom { id: string; name: string; unit: string; where: 'air' | 'surface'; signed: boolean; lo: number; hi: number; k: number }
export interface Look { view: ViewName; axis: 0 | 1 | 2; /** 0 to 1 across the tunnel. */ at: number; scale: Scale; average: boolean; dark: boolean; particles: number; /** Smoke streams: height of the rake, 0 to 1 of the object, or null for loose particles. */ rake: number | null; custom: Custom | null; /** Degrees the slice is turned about its middle. */ tilt: number; /** Level of the 3D outline, in stored units. */ level: number }
/** Whether the current view paints the catalogue field instead of its usual colours. */
export const usesCustom = (l: Look): boolean => !!l.custom && (((l.view === 'slice' || l.view === 'iso') && l.custom.where === 'air') || l.view === 'surface');
export interface FlowPlace { cell: number; shift: readonly [number, number, number]; dims: readonly [number, number, number]; ground: 'moving' | 'fixed' | 'none' }

const HEAD = /* wgsl */ `
struct G { vp: mat4x4f, eye: vec3f, h: f32, shift: vec3f, time: f32, dims: vec3f, axis: u32, size: vec3f, at: f32,
  body: vec3f, isPressure: u32, line: vec3f, moving: f32, view: vec2f, range: vec2f, step: f32, pixel: f32, rake: f32, frame: f32, ramp: array<vec4f, 5>, sealed: vec4f, wheel: vec4f };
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
const FLOW = `@group(1) @binding(0) var flow: texture_3d<f32>; @group(1) @binding(1) var air: texture_3d<f32>; @group(1) @binding(2) var samp: sampler; @group(1) @binding(3) var custom: texture_3d<f32>;\n`;
const VALUE = /* wgsl */ `
fn value(t: vec3f) -> vec2f { // value and weight
  if (g.isPressure == 2u) { let c = textureSampleLevel(custom, samp, t, 0.0); return vec2f(c.r/max(c.g, 1e-4), c.g); }
  let s = textureSampleLevel(flow, samp, t, 0.0); let a = textureSampleLevel(air, samp, t, 0.0).r; return vec2f(select(length(s.rgb), s.a, g.isPressure == 1u)/max(a, 1e-3), a);
}
fn shade(x: f32) -> vec3f { return ramp((x-g.range.x)/(g.range.y-g.range.x)); }
`;
const SURFACE = HEAD + FLOW + VALUE + /* wgsl */ `
struct V { @builtin(position) p: vec4f, @location(0) w: vec3f };
@vertex fn vs(@location(0) p: vec3f) -> V { return V(g.vp*vec4f(p, 1.0), p); }
@fragment fn fs(v: V) -> @location(0) vec4f {
  var n = normalize(cross(dpdx(v.w), dpdy(v.w))); let e = normalize(g.eye-v.w); if (dot(n, e) < 0.0) { n = -n; }
  let c = v.w/g.h+g.shift; var x = vec2f(0.0); // step off the surface until there is enough air to read
  for (var s = 0.8; s < 5.0; s += 0.8) { x = value((c+n*s)/g.dims); if (x.y > 0.35) { break; } }
  let light = 0.72+0.28*max(dot(n, normalize(vec3f(-0.4, -0.45, 0.8))), 0.0); return vec4f(select(g.body*0.6, shade(x.x), x.y > 0.02)*light, 1.0);
}`;
/** Works out swirl (Q, per S squared) and lost energy for the two volume views. */
const DERIVE = HEAD + /* wgsl */ `
@group(1) @binding(0) var flow: texture_3d<f32>; @group(1) @binding(1) var air: texture_3d<f32>; @group(1) @binding(2) var out: texture_storage_3d<rgba16float, write>;
fn f(c: vec3i) -> vec4f { return textureLoad(flow, clamp(c, vec3i(0), vec3i(textureDimensions(flow))-1), 0); }
@compute @workgroup_size(16, 2, 2) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id >= textureDimensions(flow))) { return; } let c = vec3i(id); let k = g.at/4.0; // g.at is cells per S here: half cells, central difference
  let x = (f(c+vec3i(1,0,0))-f(c-vec3i(1,0,0))).xyz*k; let y = (f(c+vec3i(0,1,0))-f(c-vec3i(0,1,0))).xyz*k; let z = (f(c+vec3i(0,0,1))-f(c-vec3i(0,0,1))).xyz*k;
  var near = 1.0; for (var i = 0; i < 6; i++) { let o = array<vec3i, 6>(vec3i(1,0,0), vec3i(-1,0,0), vec3i(0,1,0), vec3i(0,-1,0), vec3i(0,0,1), vec3i(0,0,-1))[i]; near = min(near, textureLoad(air, clamp(c+o, vec3i(0), vec3i(textureDimensions(air))-1), 0).r); }
  let v = f(c); let q = -0.5*(x.x*x.x+y.y*y.y+z.z*z.z)-(y.x*x.y+z.x*x.z+z.y*y.z);
  textureStore(out, id, vec4f(select(0.0, q, near > 0.99), select(0.0, 1.0-v.a-dot(v.xyz, v.xyz), textureLoad(air, c, 0).r > 0.99), length(v.xyz), 1.0));
}`;
const VOLUME = HEAD + /* wgsl */ `
@group(1) @binding(0) var made: texture_3d<f32>; @group(1) @binding(1) var samp: sampler; @group(2) @binding(0) var depth: texture_depth_multisampled_2d;
struct V { @builtin(position) p: vec4f, @location(0) w: vec3f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
  let face = i/6u; let q = array<vec2f, 6>(vec2f(0, 0), vec2f(1, 0), vec2f(0, 1), vec2f(0, 1), vec2f(1, 0), vec2f(1, 1))[i%6u]; let s = f32(face & 1u);
  var o = vec3f(s, q); if (face/2u == 1u) { o = vec3f(q.x, s, q.y); } else if (face/2u == 2u) { o = vec3f(q, s); } let w = world(o*g.dims); return V(g.vp*vec4f(w, 1.0), w);
}
fn iso(u: vec3f) -> f32 { let c = textureSampleLevel(made, samp, u, 0.0); return select(0.0, c.r/max(c.g, 1e-4), c.g > 0.3); }
@fragment fn fs(v: V) -> @location(0) vec4f {
  let lo = world(vec3f(0.0)); let hi = world(g.dims); let d = normalize(v.w-g.eye); let a = (lo-g.eye)/d; let b = (hi-g.eye)/d; let t0 = max(max(max(min(a.x, b.x), min(a.y, b.y)), min(a.z, b.z)), 0.0); let t1 = min(min(max(a.x, b.x), max(a.y, b.y)), max(a.z, b.z)); let stop = textureLoad(depth, vec2i(v.p.xy), 0); let ahead = g.vp*vec4f(g.eye+d, 1.0); let base = g.vp*vec4f(g.eye, 1.0); let slope = ahead-base; // clip space is linear along the ray
  let t2 = select(1e30, (stop*base.w-base.z)/(slope.z-stop*slope.w), stop < 1.0);
  if (length(v.w-g.eye) < 0.999*t1) { discard; } // the box is drawn once, through its far faces
  let S = max(max(g.size.x, g.size.y), g.size.z); let step = S/90.0; let shake = fract(sin(dot(v.p.xy, vec2f(12.9898, 78.233)))*43758.5453); var c = vec3f(0.0); var o = 0.0;
  for (var t = t0+shake*step; t < min(t1, t2) && o < 0.98; t += step) {
    let u = ((g.eye+d*t)/g.h+g.shift)/g.dims;
    if (g.axis == 5u) { // outline of one level of a chosen field
      let level = g.ramp[0].w; let sg = select(-1.0, 1.0, level >= 0.0); let e = 1.5/g.dims; if (iso(u)*sg < level*sg) { continue; }
      let n = normalize(vec3f(iso(u+vec3f(e.x,0,0))-iso(u-vec3f(e.x,0,0)), iso(u+vec3f(0,e.y,0))-iso(u-vec3f(0,e.y,0)), iso(u+vec3f(0,0,e.z))-iso(u-vec3f(0,0,e.z)))+1e-9); return vec4f(g.ramp[1].rgb*(0.55+0.45*abs(dot(n, d))), 0.9);
    }
    let m = textureSampleLevel(made, samp, u, 0.0); var k = 0.0; var tint = vec3f(0.0);
    if (g.axis == 3u) { k = smoothstep(2.0, 30.0, m.r)*0.4; tint = ramp((m.b-g.range.x)/(g.range.y-g.range.x)); } else { k = smoothstep(0.15, 1.0, m.g)*0.07; tint = ramp(clamp(1.0-m.g*0.8, 0.0, 1.0)); }
    c += (1.0-o)*k*tint; o += (1.0-o)*k;
  }
  return vec4f(c/max(o, 1e-4), o);
}`;
const SLICE = HEAD + FLOW + VALUE + /* wgsl */ `
struct V { @builtin(position) p: vec4f, @location(0) t: vec3f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
  let a = f32(i & 1u); let b = f32(i >> 1u); var t = vec3f(g.at, a, b); let turn = g.ramp[0].w; let far = select(1.0, 1.5, turn != 0.0); let s = (a-0.5)*far*cos(turn); let c = (a-0.5)*far*sin(turn);
  if (g.axis == 0u) { t = vec3f(g.at-c*g.dims.y/g.dims.x, 0.5+s, b); } else if (g.axis == 1u) { t = vec3f(0.5+s, g.at+c*g.dims.x/g.dims.y, b); } else { t = vec3f(0.5+s, b, g.at+c*g.dims.x/g.dims.z); }
  return V(g.vp*vec4f(world(t*g.dims), 1.0), t);
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  if (any(v.t < vec3f(0.0)) || any(v.t > vec3f(1.0)) || textureSampleLevel(air, samp, v.t, 0.0).r < 0.5) { discard; } return vec4f(shade(value(v.t).x), 1.0);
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
    if (g.rake >= 0.0) { let n = floor(hash(k+1u)*28.0)/27.0; d.p = vec3f(g.shift.x-0.35*S-hash(k)*3.0, mix(lo.y, hi.y, n)+(hash(k+3u)-0.5)*0.8, clamp(g.shift.z+g.rake*g.size.z/g.h+(hash(k+2u)-0.5)*0.8, 0.5, g.dims.z-0.5)); }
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
  return V(q, ramp((length(d.v)-g.range.x)/(g.range.y-g.range.x)), select(0.0, 1.0, end == 1u)*min(d.age/12.0, 1.0)*mix(0.1, 0.8, select(smoothstep(0.03, 0.3, abs(length(d.v)-1.0)), 0.8, g.rake >= 0.0))); // undisturbed air stays faint
}
@fragment fn fs(v: V) -> @location(0) vec4f { return vec4f(v.c, v.a); }`;

type Binds = Record<'slice' | 'move' | 'surface', GPUBindGroup>;
export class View {
  readonly camera: OrbitCamera;
  private readonly ctx: GPUCanvasContext; private readonly uniform: GPUBuffer; private readonly samp: GPUSampler; private readonly format: GPUTextureFormat;
  private readonly pipe: Record<'model' | 'ground' | 'slice' | 'dots' | 'cells' | 'wheel' | 'surface' | 'volume', GPURenderPipeline>; private readonly move: GPUComputePipeline; private readonly derive: GPUComputePipeline;
  private readonly groups: Record<'model' | 'ground' | 'slice' | 'wheel' | 'surface' | 'volume' | 'derive', GPUBindGroup>;
  private dots: { buf: GPUBuffer; n: number; move: GPUBindGroup; draw: GPUBindGroup } | null = null;
  private mesh: { pos: GPUBuffer; idx: GPUBuffer; n: number } | null = null; private size: number[] = [1, 1, 1];
  private flow: { f: FlowSource; at: FlowPlace; live: Binds; mean: Binds; made: GPUTexture | null; volume: GPUBindGroup | null } | null = null; private custom: GPUTexture; private stale = true; /** The picture last brought up to date: how many samples its average holds, or -1 for the live one. Null when neither is. */ private filled: number | null = null;
  private sealed: { buf: GPUBuffer; n: number; bind: GPUBindGroup } | null = null; private madeFor = false; private wheel: { pos: GPUBuffer; n: number } | null = null;
  private color: GPUTexture | null = null; private depth: GPUTexture | null = null; private frames = 0; private readonly t0 = performance.now();
  /** Share of full Retina resolution. Lowered when frames are slow. */
  quality = 1; /** Draws at this size instead of the window's, for pictures and films. */ fixed: [number, number] | null = null;
  constructor(private readonly d: GPUDevice, readonly canvas: HTMLCanvasElement) {
    this.camera = new OrbitCamera(canvas); this.ctx = canvas.getContext('webgpu')!; this.format = navigator.gpu.getPreferredCanvasFormat();
    this.ctx.configure({ device: d, format: this.format, alphaMode: 'opaque', usage: GPUTextureUsage.RENDER_ATTACHMENT });
    this.uniform = d.createBuffer({ size: 320, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.samp = d.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    const blend: GPUBlendState = { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } };
    const make = (code: string, o: { buffers?: GPUVertexBufferLayout[]; blend?: boolean; strip?: boolean; write?: boolean; behind?: boolean }) => { const module = d.createShaderModule({ code }); return d.createRenderPipeline({ layout: 'auto',
      vertex: { module, buffers: o.buffers }, fragment: { module, targets: [{ format: this.format, ...(o.blend ? { blend } : {}) }] },
      primitive: { topology: o.strip ? 'triangle-strip' : 'triangle-list' }, ...(o.behind ? {} : { depthStencil: { format: 'depth32float' as const, depthCompare: 'less' as const, depthWriteEnabled: o.write ?? false }, multisample: { count: 4 } }) }); };
    this.pipe = { model: make(MODEL, { buffers: [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }], write: true }), ground: make(GROUND, { strip: true, blend: true }), surface: make(SURFACE, { buffers: [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }], write: true }), volume: make(VOLUME, { blend: true, behind: true }), cells: make(CELLS, { write: true }), wheel: make(MARK('g.wheel.rgb'), { buffers: [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }], blend: true }), slice: make(SLICE, { strip: true, write: true }), dots: make(DOTS, { strip: true, blend: true }) };
    this.move = d.createComputePipeline({ layout: 'auto', compute: { module: d.createShaderModule({ code: MOVE }) } }); this.derive = d.createComputePipeline({ layout: 'auto', compute: { module: d.createShaderModule({ code: DERIVE }) } });
    this.custom = this.blank();
    const u = (p: GPURenderPipeline | GPUComputePipeline) => d.createBindGroup({ layout: p.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: this.uniform } }] });
    this.groups = { model: u(this.pipe.model), ground: u(this.pipe.ground), slice: u(this.pipe.slice), wheel: u(this.pipe.wheel), surface: u(this.pipe.surface), volume: u(this.pipe.volume), derive: u(this.derive) };
  }
  private blank(): GPUTexture { return this.d.createTexture({ size: [1, 1, 1], dimension: '3d', format: 'rg16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST }); }
  /** Value and weight per half-resolution cell, for the catalogue field on show. */
  setCustom(v: Float16Array<ArrayBuffer> | null, size: readonly number[] = [1, 1, 1]): void {
    this.custom.destroy(); if (!v) this.custom = this.blank(); else { this.custom = this.d.createTexture({ size: [...size], dimension: '3d', format: 'rg16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST }); this.d.queue.writeTexture({ texture: this.custom }, v, { bytesPerRow: size[0]! * 4, rowsPerImage: size[1]! }, [...size]); }
    if (this.flow) this.bindFlow(this.flow.f, this.flow.at);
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
  /** Triangle corners in metres marking wheels chosen by position, and probes. */
  setMarks(p: Float32Array): void {
    this.wheel?.pos.destroy(); this.wheel = null; if (!p.length) return; const pos = this.d.createBuffer({ size: p.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.d.queue.writeBuffer(pos, 0, p as Float32Array<ArrayBuffer>); this.wheel = { pos, n: p.length / 3 };
  }
  setFlow(f: FlowSource | null, at?: FlowPlace): void {
    this.flow?.made?.destroy(); this.flow = null; this.stale = true; this.filled = null; if (!f || !at) return;
    this.bindFlow(f, at); this.frames = 0; this.dots?.buf.destroy(); this.dots = null;
  }
  private bindFlow(f: FlowSource, at: FlowPlace): void {
    const g = (t: GPUTexture, l: GPUBindGroupLayout, custom = true) => this.d.createBindGroup({ layout: l, entries: [{ binding: 0, resource: t.createView() }, { binding: 1, resource: f.air.createView() }, { binding: 2, resource: this.samp }, ...(custom ? [{ binding: 3, resource: this.custom.createView() }] : [])] });
    const both = (t: GPUTexture) => ({ slice: g(t, this.pipe.slice.getBindGroupLayout(1)), move: g(t, this.move.getBindGroupLayout(1), false), surface: g(t, this.pipe.surface.getBindGroupLayout(1)) });
    this.flow = { f, at, live: both(f.live), mean: both(f.mean), made: this.flow?.made ?? null, volume: this.flow?.volume ?? null };
  }
  /** Where a click meets the slice, in metres on the object. Null off the slice or outside the tunnel. */
  pick(clientX: number, clientY: number, look: Look): [number, number, number] | null {
    const p = this.flow; if (!p || look.view !== 'slice') return null; const b = this.canvas.getBoundingClientRect(), inv = this.camera.matrix.clone().invert(), q = new Vector3(((clientX - b.left) / b.width) * 2 - 1, 1 - ((clientY - b.top) / b.height) * 2, 0.5).applyMatrix4(inv), e = this.camera.eye, dir = q.sub(e), { dims, shift, cell } = p.at, a = (look.tilt * Math.PI) / 180;
    const c = [dims[0] / 2, dims[1] / 2, dims[2] / 2]; c[look.axis] = look.at * dims[look.axis]; const o = c.map((v, i) => (v - shift[i]!) * cell), n = look.axis === 0 ? [Math.cos(a), Math.sin(a), 0] : look.axis === 1 ? [-Math.sin(a), Math.cos(a), 0] : [-Math.sin(a), 0, Math.cos(a)];
    const N = new Vector3(...n), t = N.dot(new Vector3(...o).sub(e)) / N.dot(dir); if (!(t > 0)) return null; const w = e.clone().addScaledVector(dir, t), g = w.toArray().map((v, i) => v / cell + shift[i]!); return g.every((v, i) => v >= 0 && v <= dims[i]!) ? (w.toArray() as [number, number, number]) : null;
  }
  frame(): void { this.camera.frame(this.size); }
  draw(look: Look, refresh: boolean): void {
    const { d, canvas } = this, r = devicePixelRatio * this.quality, w = this.fixed?.[0] ?? Math.max(1, Math.round(canvas.clientWidth * r)), h = this.fixed?.[1] ?? Math.max(1, Math.round(canvas.clientHeight * r));
    if (canvas.width !== w || canvas.height !== h || !this.color) {
      canvas.width = w; canvas.height = h; this.color?.destroy(); this.depth?.destroy();
      this.color = d.createTexture({ size: [w, h], sampleCount: 4, format: this.format, usage: GPUTextureUsage.RENDER_ATTACHMENT }); this.depth = d.createTexture({ size: [w, h], sampleCount: 4, format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    }
    this.camera.update(w / h);
    const c = SCENE[look.dark ? 'dark' : 'light'], a = new ArrayBuffer(320), f = new Float32Array(a), u = new Uint32Array(a), p = this.flow, dims = p?.at.dims ?? [1, 1, 1], custom = usesCustom(look) ? look.custom : null, iso = look.view === 'iso' && !!custom, volume = look.view === 'vortices' || look.view === 'wake', scale: Scale = custom ? (custom.signed ? 'pressure' : 'speed') : look.view === 'air' || volume ? 'speed' : look.scale, range = custom ? [custom.lo, custom.hi] : RANGE[scale];
    f.set(this.camera.matrix.elements); f.set([...this.camera.eye.toArray(), p?.at.cell ?? 1], 16); f.set([...(p?.at.shift ?? [0, 0, 0]), (performance.now() - this.t0) / 1000], 20);
    f.set(dims, 24); u[27] = look.view === 'vortices' ? 3 : look.view === 'wake' ? 4 : look.view === 'iso' ? 5 : look.axis; f.set([...this.size, volume && p ? Math.max(...this.size) / p.at.cell : look.at], 28); f.set(rgb(c.body), 32); u[35] = custom ? 2 : scale === 'pressure' ? 1 : 0; f.set([...rgb(c.line), p?.at.ground === 'moving' ? 1 : 0], 36);
    f.set([w, h, ...range, dims[0]! / 300, (this.fixed ? this.fixed[1] / 900 : devicePixelRatio * this.quality) * 1.6, look.rake ?? -1, this.frames++], 40); stops(scale, look.dark).forEach((s, i) => f.set([...rgb(s), i ? 1 : look.view === 'iso' ? look.level : (look.tilt * Math.PI) / 180], 48 + 4 * i)); f.set(rgb(c.sealed), 68); f.set(rgb(c.wheel), 72);
    d.queue.writeBuffer(this.uniform, 0, a);
    const enc = d.createCommandEncoder(), src = p && (look.average && p.f.samples ? p.mean : p.live);
    if (p) { // only the picture on show, and at once when the other one was shown before
      const want = src === p.mean ? p.f.samples : -1, other = this.filled === null || (want < 0) !== (this.filled < 0);
      if (other || (refresh && (want < 0 || want !== this.filled))) { if (want < 0) p.f.updateLive(enc); else p.f.updateMean(enc); this.filled = want; this.stale = true; }
    }
    if (p && src && volume && (this.stale || this.madeFor !== look.average)) {
      if (!p.made) { p.made = d.createTexture({ size: p.f.size, dimension: '3d', format: 'rgba16float', usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING }); p.volume = d.createBindGroup({ layout: this.pipe.volume.getBindGroupLayout(1), entries: [{ binding: 0, resource: p.made.createView() }, { binding: 1, resource: this.samp }] }); }
      const m = enc.beginComputePass(); m.setPipeline(this.derive); m.setBindGroup(0, this.groups.derive); m.setBindGroup(1, d.createBindGroup({ layout: this.derive.getBindGroupLayout(1), entries: [(look.average && p.f.samples ? p.f.mean : p.f.live).createView(), p.f.air.createView(), p.made.createView()].map((resource, binding) => ({ binding, resource })) }));
      m.dispatchWorkgroups(Math.ceil(p.f.size[0] / 16), Math.ceil(p.f.size[1] / 2), Math.ceil(p.f.size[2] / 2)); m.end(); this.stale = false; this.madeFor = look.average;
    }
    if (p && src && look.view === 'air') {
      if (this.dots?.n !== look.particles) {
        this.dots?.buf.destroy(); const buf = d.createBuffer({ size: look.particles * 32, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        const init = new Float32Array(look.particles * 8); for (let i = 0; i < look.particles; i++) { init[8 * i] = init[8 * i + 1] = init[8 * i + 2] = 1; init[8 * i + 3] = -1; } d.queue.writeBuffer(buf, 0, init);
        const e = [{ binding: 0, resource: { buffer: this.uniform } }, { binding: 1, resource: { buffer: buf } }];
        this.dots = { buf, n: look.particles, move: d.createBindGroup({ layout: this.move.getBindGroupLayout(0), entries: e }), draw: d.createBindGroup({ layout: this.pipe.dots.getBindGroupLayout(0), entries: e }) };
      }
      const m = enc.beginComputePass(); m.setPipeline(this.move); m.setBindGroup(0, this.dots.move); m.setBindGroup(1, src.move); m.dispatchWorkgroups(Math.ceil(look.particles / 64)); m.end();
    }
    const [R, G, B] = rgb(c.back), out = this.ctx.getCurrentTexture().createView(), q = enc.beginRenderPass({ colorAttachments: [{ view: this.color.createView(), resolveTarget: out, clearValue: [R, G, B, 1], loadOp: 'clear', storeOp: 'discard' }],
      depthStencilAttachment: { view: this.depth!.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: volume || iso ? 'store' : 'discard' } });
    if (this.mesh) { const paint = p && src && look.view === 'surface'; q.setPipeline(paint ? this.pipe.surface : this.pipe.model); q.setBindGroup(0, paint ? this.groups.surface : this.groups.model); if (paint) q.setBindGroup(1, src.surface); q.setVertexBuffer(0, this.mesh.pos); q.setIndexBuffer(this.mesh.idx, 'uint32'); q.drawIndexed(this.mesh.n); }
    if (p && this.sealed && (look.view === 'air' || look.view === 'slice')) { q.setPipeline(this.pipe.cells); q.setBindGroup(0, this.sealed.bind); q.draw(36, this.sealed.n); }
    if (p && src && look.view === 'slice') { q.setPipeline(this.pipe.slice); q.setBindGroup(0, this.groups.slice); q.setBindGroup(1, src.slice); q.draw(4); }
    if (p && p.at.ground !== 'none') { q.setPipeline(this.pipe.ground); q.setBindGroup(0, this.groups.ground); q.draw(4); }
    if (p && src && look.view === 'air' && this.dots) { q.setPipeline(this.pipe.dots); q.setBindGroup(0, this.dots.draw); q.draw(4, this.dots.n); }
    if (this.wheel) { q.setPipeline(this.pipe.wheel); q.setBindGroup(0, this.groups.wheel); q.setVertexBuffer(0, this.wheel.pos); q.draw(this.wheel.n); }
    q.end();
    if (p && ((p.volume && volume) || iso)) { // drawn after everything solid, so the haze stops exactly at the object
      const v = enc.beginRenderPass({ colorAttachments: [{ view: out, loadOp: 'load', storeOp: 'store' }] }); v.setPipeline(this.pipe.volume); v.setBindGroup(0, this.groups.volume); v.setBindGroup(1, iso ? d.createBindGroup({ layout: this.pipe.volume.getBindGroupLayout(1), entries: [{ binding: 0, resource: this.custom.createView() }, { binding: 1, resource: this.samp }] }) : p.volume!);
      v.setBindGroup(2, d.createBindGroup({ layout: this.pipe.volume.getBindGroupLayout(2), entries: [{ binding: 0, resource: this.depth!.createView() }] })); v.draw(36); v.end();
    }
    d.queue.submit([enc.finish()]);
  }
  dispose(): void { this.camera.dispose(); for (const x of [this.custom, this.flow?.made, this.mesh?.pos, this.mesh?.idx, this.dots?.buf, this.sealed?.buf, this.wheel?.pos, this.uniform, this.color, this.depth]) x?.destroy(); }
}
