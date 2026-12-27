import { bufferOf, C, opp, dirOf, Q, W } from './lattice';
import { BSTRIDE, FSTRIDE, GROUP } from './types';

export interface KernelOptions { f16: boolean; periodicX: boolean }

const f = (v: number): string => { const s = v.toPrecision(9); return /[.e]/.test(s) ? s : s + '.0'; };
const list = (v: readonly number[], fmt: (n: number) => string): string => v.map(fmt).join(',');
const SCALE = '32768.0';

/** Cells per work group of the bulk kernel, and the most groups WebGPU allows along one axis. */
export const LINE = 256, MAX_GROUPS = 65535;
/** Work groups for `n` items taken in one line, `size` to a group. Item = y * size * MAX_GROUPS + x. */
export const lineGroups = (n: number, size = LINE): [number, number] => { const g = Math.ceil(n / size), rows = Math.ceil(g / MAX_GROUPS); return [rows > 1 ? MAX_GROUPS : g, rows]; };

/** WGSL has no unary plus. */
const lead = (s: string): string => s.replace(/^\+/, '');

/** Signed sum such as `g1-g2+g7`, for direction component `a`. */
const signed = (a: number, name: (i: number) => string): string =>
  lead(C.map((c, i) => (c[a] === 0 ? '' : `${c[a]! > 0 ? '+' : '-'}${name(i)}`)).join(''));

export const PARAMS_BYTES = 112;
const params = /* wgsl */ `
struct Params {
  nx: u32, ny: u32, nz: u32, n: u32,          // slab cells, ghosts included
  x0: i32, gnx: i32, ghostL: u32, ghostR: u32, // global x of local x = 0
  U: f32, nu: f32, tau0: f32, cs2: f32,
  N: f32, ground: u32, wall: u32, bcount: u32, // ground: 0 none, 1 fixed, 2 moving
  refp: vec3f, alpha: f32,
  zref: f32, phase: u32, groups: u32, pad0: u32,
  pad1: vec4u,
};`;

function common(o: KernelOptions): string {
  const T = o.f16 ? 'f16' : 'f32';
  const rd = (e: string) => (o.f16 ? `f32(${e})*${f(1 / 32768)}` : e);
  const wr = (e: string) => (o.f16 ? `f16((${e})*${SCALE})` : e);
  return /* wgsl */ `${o.f16 ? 'enable f16;' : ''}
${params}
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> s0: array<${T}>;
@group(0) @binding(2) var<storage, read> s1: array<${T}>;
@group(0) @binding(3) var<storage, read> s2: array<${T}>;
@group(0) @binding(4) var<storage, read_write> d0: array<${T}>;
@group(0) @binding(5) var<storage, read_write> d1: array<${T}>;
@group(0) @binding(6) var<storage, read_write> d2: array<${T}>;
@group(0) @binding(7) var<storage, read> flags: array<u32>;
const CX = array<i32,19>(${list(C.map((c) => c[0]), String)});
const CY = array<i32,19>(${list(C.map((c) => c[1]), String)});
const CZ = array<i32,19>(${list(C.map((c) => c[2]), String)});
const W = array<f32,19>(${list(W, f)});
const OPP = array<u32,19>(${list(C.map((_, i) => opp(i)), (n) => n + 'u')});
const MY = array<u32,19>(${list(C.map((c) => dirOf(c[0], -c[1], c[2])), (n) => n + 'u')});
const MZ = array<u32,19>(${list(C.map((c) => dirOf(c[0], c[1], -c[2])), (n) => n + 'u')});
fn flagAt(k: u32) -> u32 { return (flags[k >> 2u] >> ((k & 3u) * 8u)) & 255u; }
fn load(i: u32, k: u32) -> f32 {
  if (i < 7u) { return ${rd('s0[i*P.n+k]')}; }
  if (i < 13u) { return ${rd('s1[(i-7u)*P.n+k]')}; }
  return ${rd('s2[(i-13u)*P.n+k]')};
}
fn save(i: u32, k: u32, v: f32) {
  if (i < 7u) { d0[i*P.n+k] = ${wr('v')}; }
  else if (i < 13u) { d1[(i-7u)*P.n+k] = ${wr('v')}; }
  else { d2[(i-13u)*P.n+k] = ${wr('v')}; }
}
fn cv(i: u32) -> vec3f { return vec3f(f32(CX[i]), f32(CY[i]), f32(CZ[i])); }
fn feq(i: u32, d: f32, u: vec3f) -> f32 {
  let cu = 3.0*dot(cv(i), u);
  return W[i]*(d + (1.0+d)*(cu + 0.5*cu*cu - 1.5*dot(u,u)));
}
fn inflow(z: u32) -> vec3f {
  if (P.alpha > 0.0) { return vec3f(P.U*min(pow((f32(z)+0.5)/P.zref, P.alpha), 1.6), 0.0, 0.0); }
  return vec3f(P.U, 0.0, 0.0);
}
// Pull across the ground or a slip wall. Only called for cells on the tunnel's edge.
fn pullEdge(i: u32, x: u32, y: u32, z: u32, k: u32) -> f32 {
  let Y0 = i32(y)-CY[i]; let Z0 = i32(z)-CZ[i];
  if (P.ground != 0u && Z0 < 0) {
    return load(OPP[i], k) + select(0.0, 6.0*W[i]*f32(CX[i])*P.U, P.ground == 2u);
  }
  var j = i; var Y = u32(Y0); var Z = u32(Z0);
  if (Y0 < 0 || Y0 >= i32(P.ny)) { j = MY[j]; Y = y; }
  if (Z0 < 0 || Z0 >= i32(P.nz)) { j = MZ[j]; Z = z; }
  return load(j, (Z*P.ny+Y)*P.nx + u32(i32(x)-CX[i]));
}
fn isEdge(y: u32, z: u32) -> bool { return y == 0u || y == P.ny-1u || z == 0u || z == P.nz-1u; }
fn collide(g: ptr<function, array<f32,19>>, k: u32, X: i32, z: u32) {
  ${C.map((_, i) => `let g${i} = (*g)[${i}];`).join(' ')}
  let d = ${C.map((_, i) => `g${i}`).join('+')};
  let ir = 1.0/(1.0+d);
  let u = vec3f(${[0, 1, 2].map((a) => signed(a, (i) => `g${i}`)).join(', ')})*ir;
  let r = 1.0+d; let uu = dot(u,u);
  // Second moment of g - feq. On D3Q19 the equilibrium part is exactly d/3 I + rho u u.
  var xx = ${C.map((c, i) => (c[0] ? `g${i}` : '')).filter(Boolean).join('+')} - d*${f(1 / 3)} - r*u.x*u.x;
  var yy = ${C.map((c, i) => (c[1] ? `g${i}` : '')).filter(Boolean).join('+')} - d*${f(1 / 3)} - r*u.y*u.y;
  var zz = ${C.map((c, i) => (c[2] ? `g${i}` : '')).filter(Boolean).join('+')} - d*${f(1 / 3)} - r*u.z*u.z;
  let xy = g7+g8-g13-g14 - r*u.x*u.y;
  let xz = g9+g10-g15-g16 - r*u.x*u.z;
  let yz = g11+g12-g17-g18 - r*u.y*u.z;
  let tr = (xx+yy+zz)*${f(1 / 3)};
  xx -= tr; yy -= tr; zz -= tr;
  let mag = sqrt(xx*xx+yy*yy+zz*zz+2.0*(xy*xy+xz*xz+yz*yz));
  let tau = 0.5*(P.tau0 + sqrt(P.tau0*P.tau0 + ${f(18 * Math.SQRT2)}*P.cs2*mag*ir));
  let w = 4.5*(1.0-1.0/tau);
  let base = d - 1.5*r*uu;
  ${o.periodicX ? '' : `var so = (f32(X)-(f32(P.gnx)-0.8*P.N))/(0.8*P.N); so = select(0.0, 0.1*so*so, so > 0.0);
  var si = 1.0-f32(X)/(0.6*P.N); si = select(0.0, 0.1*si*si, si > 0.0);
  let sponge = so > 0.0 || si > 0.0;
  var uin = vec3f(0.0); if (si > 0.0) { uin = inflow(z); }`}
  ${C.map((c, i) => {
    const cu = lead(c.map((v, a) => (v ? `${v > 0 ? '+' : '-'}u.${'xyz'[a]}` : '')).join(''));
    const nn: string[] = [];
    if (c[0]) nn.push('+xx'); if (c[1]) nn.push('+yy'); if (c[2]) nn.push('+zz');
    if (c[0] && c[1]) nn.push(`${c[0] * c[1] > 0 ? '+' : '-'}2.0*xy`);
    if (c[0] && c[2]) nn.push(`${c[0] * c[2] > 0 ? '+' : '-'}2.0*xz`);
    if (c[1] && c[2]) nn.push(`${c[1] * c[2] > 0 ? '+' : '-'}2.0*yz`);
    const [b, s] = bufferOf(i);
    return `{ ${i ? `let e = ${cu}; ` : ''}var v = ${f(W[i]!)}*(base${i ? ` + r*(3.0*e+4.5*e*e) + w*(${lead(nn.join(''))})` : ''});
    ${o.periodicX ? '' : `if (sponge) { v = v + si*(feq(${i}u, 0.0, uin)-v) - so*${f(W[i]!)}*d; }`}
    d${b}[${s}u*P.n+k] = ${wr('v')}; }`;
  }).join('\n  ')}
}
`;
}

export function bulkKernel(o: KernelOptions): string {
  const rd = (e: string) => (o.f16 ? `f32(${e})*${f(1 / 32768)}` : e);
  const fast = C.map((c, i) => {
    const [b, s] = bufferOf(i);
    const t = [
      c[0] ? `${c[0] > 0 ? '-' : '+'}1` : '',
      c[1] ? `${c[1] > 0 ? '-' : '+'}nx` : '',
      c[2] ? `${c[2] > 0 ? '-' : '+'}nxy` : ''].join('');
    return `g[${i}] = ${rd(`s${b}[${s}u*P.n+u32(ki${t})]`)};`;
  }).join('\n    ');
  return common(o) + /* wgsl */ `
// One straight walk through memory. Work groups shaped as blocks or tunnel rows are up to 1.5 times slower, because the
// chip then reads memory out of order. See docs/measurements.md.
@compute @workgroup_size(${LINE})
fn main(@builtin(global_invocation_id) id: vec3u) {
  let k = id.y*${LINE * MAX_GROUPS}u+id.x;
  if (k >= P.n || flagAt(k) != 0u) { return; }
  let row = k/P.nx; let x = k-row*P.nx; let z = row/P.ny; let y = row-z*P.ny;
  if (x < P.ghostL || x >= P.nx-P.ghostR) { return; }
  let X = i32(x)+P.x0;
  var g: array<f32,19>;
  ${o.periodicX ? `
  for (var i = 0u; i < 19u; i++) {
    let xs = u32((i32(x)-CX[i]+P.gnx)%P.gnx);
    let Y0 = i32(y)-CY[i]; let Z0 = i32(z)-CZ[i];
    var j = i; var Y = u32(Y0); var Z = u32(Z0);
    if (Y0 < 0 || Y0 >= i32(P.ny)) { j = MY[j]; Y = y; }
    if (Z0 < 0 || Z0 >= i32(P.nz)) { j = MZ[j]; Z = z; }
    g[i] = load(j, (Z*P.ny+Y)*P.nx+xs);
  }` : `
  if (X == 0) { let u = inflow(z); for (var i = 0u; i < 19u; i++) { save(i, k, feq(i, 0.0, u)); } return; }
  if (X == P.gnx-1) {
    var d = 0.0; var u = vec3f(0.0);
    for (var i = 0u; i < 19u; i++) { let v = load(i, k-1u); d += v; u += cv(i)*v; }
    u /= 1.0+d;
    for (var i = 0u; i < 19u; i++) { save(i, k, feq(i, 0.0, u)); }
    return;
  }
  if (isEdge(y, z)) {
    for (var i = 0u; i < 19u; i++) { g[i] = pullEdge(i, x, y, z, k); }
  } else {
    let ki = i32(k); let nx = i32(P.nx); let nxy = i32(P.nx*P.ny);
    ${fast}
  }`}
  collide(&g, k, X, z);
}`;
}

export function boundaryKernel(o: KernelOptions): string {
  return common(o) + /* wgsl */ `
@group(0) @binding(8) var<storage, read> B: array<u32>;
@group(0) @binding(9) var<storage, read_write> F: array<f32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u, @builtin(num_workgroups) nw: vec3u) {
  let at = id.y*nw.x*64u+id.x;
  if (at >= P.bcount) { return; }
  let b = at*${BSTRIDE}u; let k = B[b];
  if (k == 0xffffffffu) { return; }
  let mask = B[b+1u];
  let x = k%P.nx; let y = (k/P.nx)%P.ny; let z = k/(P.nx*P.ny);
  let m = vec3f(bitcast<f32>(B[b+3u]), bitcast<f32>(B[b+4u]), bitcast<f32>(B[b+5u]));
  let uw = vec3f(bitcast<f32>(B[b+15u]), bitcast<f32>(B[b+16u]), bitcast<f32>(B[b+17u]));
  let cell = vec3f(f32(i32(x)+P.x0), f32(y), f32(z))+0.5-P.refp;
  let edge = isEdge(y, z);
  var g: array<f32,19>; var p: array<f32,19>; var qs: array<f32,19>;
  for (var i = 0u; i < 19u; i++) { p[i] = load(i, k); }
  var force = vec3f(0.0); var moment = vec3f(0.0);
  for (var i = 0u; i < 19u; i++) {
    if ((mask & (1u << i)) == 0u) {
      if (edge) { g[i] = pullEdge(i, x, y, z, k); }
      else { g[i] = load(i, u32(i32(k)-(CX[i]+i32(P.nx)*(CY[i]+i32(P.ny)*CZ[i])))); }
      continue;
    }
    let j = OPP[i]; let word = B[b+6u+((i-1u) >> 1u)];
    let q = f32((word >> (((i-1u) & 1u)*16u)) & 0xffffu)/65535.0; qs[i] = q;
    let v = p[j]; let wv = 6.0*W[i]*dot(cv(i), uw);
    if (q >= 0.5) { g[i] = v/(2.0*q) + (1.0-1.0/(2.0*q))*p[i] + wv/(2.0*q); }
    else {
      let X2 = i32(x)+P.x0+CX[i]; let Y2 = i32(y)+CY[i]; let Z2 = i32(z)+CZ[i];
      var ok = X2 < P.gnx && Y2 >= 0 && Y2 < i32(P.ny) && Z2 >= 0 && Z2 < i32(P.nz);
      var k2 = 0u;
      if (ok) { k2 = (u32(Z2)*P.ny+u32(Y2))*P.nx+u32(i32(x)+CX[i]); ok = flagAt(k2) != 1u; }
      if (ok) { g[i] = 2.0*q*v + (1.0-2.0*q)*load(j, k2) + wv; } else { g[i] = v + wv; }
    }
    let df = (v+g[i])*cv(j);
    force += df; moment += cross(cell+q*cv(j), df);
  }
  var d = 0.0; var u = vec3f(0.0);
  for (var i = 0u; i < 19u; i++) { d += p[i]; u += cv(i)*p[i]; }
  u /= 1.0+d;
  let ur = u-uw; let tv = ur-dot(ur, m)*m; let ut = length(tv);
  var shear = 0.0; var slip = 0.0;
  // The log law needs one wall behind one clear normal. In inside corners (9 or more blocked directions), and where a
  // blocked direction points away from the surface the normal describes (ragged or thin geometry), the slip pushes air
  // into another wall until the run diverges, so those cells use plain bounce-back. The oracle shapes stay below both
  // limits (8 and 0.062), so this changes nothing the reference solver covers. See docs/measurements.md.
  var away = -1.0;
  for (var i = 1u; i < 19u; i++) { if ((mask & (1u << i)) != 0u) { away = max(away, dot(cv(OPP[i]), m)); } }
  if (P.wall != 0u && ut > 1e-6 && countOneBits(mask) <= 8u && away <= 0.1) {
    let t = tv/ut;
    var us = 0.05*ut;
    for (var s = 0; s < 4; s++) { us = ut/(2.44*log(max(us*0.5/P.nu, 2.0))+5.2); }
    shear = us*us;
    var Ft = 0.0; var S = 0.0;
    for (var i = 1u; i < 19u; i++) { if ((mask & (1u << i)) != 0u) {
      let j = OPP[i]; let ct = dot(cv(j), t);
      Ft += (p[j]+g[i]-2.0*W[j]*d)*ct; S += W[j]*ct*ct;
    } }
    if (S > 1e-6) {
      slip = clamp((Ft-(1.0+d)*us*us)/(6.0*(1.0+d)*S), 0.0, ut);
      for (var i = 1u; i < 19u; i++) { if ((mask & (1u << i)) != 0u) {
        let j = OPP[i]; let add = -6.0*W[j]*(1.0+d)*dot(cv(j), t)*slip;
        g[i] += add; g[0] -= add; let df = add*cv(j); // taken from the resting air, so edges neither add nor remove any
        force += df; moment += cross(cell+qs[i]*cv(j), df);
      } }
    }
  } else if (ut > 1e-6) { shear = P.nu*ut/0.5; }
  let pf = dot(force, m)*m;
  let o = at*${FSTRIDE}u; let keep = P.phase == 1u;
  let rec = array<f32,12>(force.x, force.y, force.z, d, moment.x, moment.y, moment.z, shear, pf.x, pf.y, pf.z, ut);
  for (var i = 0u; i < 12u; i++) { F[o+i] = rec[i] + select(0.0, F[o+i], keep); }
  collide(&g, k, i32(x)+P.x0, z);
}`;
}

/** Adds each group of 256 boundary cells into one partial sum, averaged over a pair of steps. */
export const forcesKernel = /* wgsl */ `
struct Slot { index: u32, groups: u32 };
@group(0) @binding(0) var<uniform> S: Slot;
@group(0) @binding(1) var<storage, read> F: array<f32>;
@group(0) @binding(2) var<storage, read_write> H: array<f32>;
@compute @workgroup_size(16)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let g = id.x; if (g >= S.groups) { return; }
  var a = array<f32,12>();
  for (var j = 0u; j < ${GROUP}u; j++) { for (var i = 0u; i < 12u; i++) { a[i] += F[(g*${GROUP}u+j)*12u+i]; } }
  for (var i = 0u; i < 12u; i++) { H[(S.index*S.groups+g)*12u+i] = 0.5*a[i]; }
}`;

/** Copies the touching x planes between two neighbouring slabs: a is upstream of b. */
export function haloKernel(f16: boolean): string {
  const T = f16 ? 'f16' : 'f32';
  return /* wgsl */ `${f16 ? 'enable f16;' : ''}
struct H { anx: u32, bnx: u32, ny: u32, nz: u32 };
@group(0) @binding(0) var<uniform> P: H;
${[0, 1, 2].map((b) => `@group(0) @binding(${1 + b}) var<storage, read_write> a${b}: array<${T}>;
@group(0) @binding(${4 + b}) var<storage, read_write> b${b}: array<${T}>;`).join('\n')}
@compute @workgroup_size(16, 4)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.ny || id.y >= P.nz) { return; }
  let row = id.y*P.ny+id.x; let ka = row*P.anx; let kb = row*P.bnx;
  let na = P.anx*P.ny*P.nz; let nb = P.bnx*P.ny*P.nz;
  ${Array.from({ length: Q }, (_, i) => {
    const [b, s] = bufferOf(i);
    return `b${b}[${s}u*nb+kb] = a${b}[${s}u*na+ka+P.anx-2u]; a${b}[${s}u*na+ka+P.anx-1u] = b${b}[${s}u*nb+kb+1u];`;
  }).join('\n  ')}
}`;
}
