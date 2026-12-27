// The files of SPEC section 12's import torture test. Made here, by Blender, or taken from the import libraries' own samples.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, Group, IcosahedronGeometry, Mesh, type Object3D, SphereGeometry, TorusGeometry, TubeGeometry, CatmullRomCurve3, Vector3 } from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js';
import { PLYExporter } from 'three/examples/jsm/exporters/PLYExporter.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import type { Files, ImportReason } from '../../src/import/types';

const root = process.cwd() + '/', made = root + 'tests/fixtures/generated/', BLENDER = '/Applications/Blender.app/Contents/MacOS/Blender';
export const hasBlender = existsSync(BLENDER);
export interface Case { name: string; files: () => Files | Promise<Files>; via?: string; fails?: ImportReason; hides?: number; length?: number; note?: RegExp }

const g = globalThis as Record<string, unknown>;
g.requestAnimationFrame ??= (f: () => void) => f();
g.FileReader ??= class { result: unknown; onloadend?: () => void; readAsArrayBuffer(b: Blob) { void b.arrayBuffer().then((r) => { this.result = r; this.onloadend?.(); }); } };

const one = (n: string, b: Uint8Array | string): Files => new Map([[n, typeof b === 'string' ? strToU8(b) : b]]);
const disk = (n: string, p: string) => (): Files => one(n, new Uint8Array(readFileSync(p)));
const lib = (p: string) => disk(p.split('/').pop()!, root + 'node_modules/' + p);
const occt = (p: string) => lib('occt-import-js/test/testfiles/' + p);
export function blenderFixtures(): void {
  if (!hasBlender || existsSync(made + 'rigged.glb')) return;
  mkdirSync(made, { recursive: true });
  execFileSync(BLENDER, ['--background', '--factory-startup', '--python', root + 'tests/fixtures/blender.py', '--', made], { stdio: 'ignore' });
}
const group = (...m: [string, BufferGeometry, number?, number?, number?][]): Group => {
  const s = new Group(); for (const [n, geo, x = 0, y = 0, z = 0] of m) { const o = new Mesh(geo); o.name = n; o.position.set(x, y, z); s.add(o); }
  s.updateMatrixWorld(true); return s;
};
const stl = (o: Object3D): Uint8Array => new Uint8Array((new STLExporter().parse(o, { binary: true }) as DataView).buffer as ArrayBuffer);
const obj = (o: Object3D): string => new OBJExporter().parse(o);
const glb = async (o: Object3D): Promise<Uint8Array> => new Uint8Array(await new GLTFExporter().parseAsync(o, { binary: true }) as ArrayBuffer);
const STL = (name: string, make: () => Object3D, extra: Partial<Case> = {}): Case => ({ name, files: () => one(name.replace(/\W+/g, '-') + '.stl', stl(make())), ...extra });
const tris = (geo: BufferGeometry, keep: (t: number) => boolean, flip: (t: number) => boolean = () => false): BufferGeometry => {
  const s = geo.toNonIndexed(), p = s.getAttribute('position'), out: number[] = [];
  for (let t = 0; t < p.count / 3; t++) if (keep(t)) for (const c of flip(t) ? [0, 2, 1] : [0, 1, 2]) out.push(p.getX(3 * t + c), p.getY(3 * t + c), p.getZ(3 * t + c));
  return new BufferGeometry().setAttribute('position', new BufferAttribute(Float32Array.from(out), 3));
};
const rnd = (seed: number) => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };

// A 3 x 1 x 1 metre block as plain text, for the formats written out below.
const V = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [3 * (i & 1), (i >> 1) & 1, i >> 2]), F = [[0, 2, 1], [1, 2, 3], [4, 5, 6], [5, 7, 6], [0, 1, 4], [1, 5, 4], [2, 6, 3], [3, 6, 7], [0, 4, 2], [2, 4, 6], [1, 3, 5], [3, 7, 5]];
const verts = V.map((v) => v.join(' ')).join('\n'), flat = (l: number[][]) => l.flat().join(' ');
const DAE = `<?xml version="1.0"?><COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1"><asset><unit name="centimeter" meter="0.01"/><up_axis>Z_UP</up_axis></asset><library_geometries><geometry id="g" name="cube"><mesh><source id="p"><float_array id="pa" count="24">${V.map((v) => v.map((c) => c * 100).join(' ')).join(' ')}</float_array><technique_common><accessor source="#pa" count="8" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source><vertices id="v"><input semantic="POSITION" source="#p"/></vertices><triangles count="12"><input semantic="VERTEX" source="#v" offset="0"/><p>${flat(F)}</p></triangles></mesh></geometry></library_geometries><library_visual_scenes><visual_scene id="s"><node id="n" name="cube"><instance_geometry url="#g"/></node></visual_scene></library_visual_scenes><scene><instance_visual_scene url="#s"/></scene></COLLADA>`;
const MF = `<?xml version="1.0"?><model unit="inch" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><object id="1" type="model"><mesh><vertices>${V.map((v) => `<vertex x="${v[0]}" y="${v[1]}" z="${v[2]}"/>`).join('')}</vertices><triangles>${F.map((f) => `<triangle v1="${f[0]}" v2="${f[1]}" v3="${f[2]}"/>`).join('')}</triangles></mesh></object></resources><build><item objectid="1"/></build></model>`;
const mf3 = (): Uint8Array => zipSync({ '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'), '_rels/.rels': strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'), '3D/3dmodel.model': strToU8(MF) });
const AMF = `<?xml version="1.0"?><amf unit="meter"><object id="1"><mesh><vertices>${V.map((v) => `<vertex><coordinates><x>${v[0]}</x><y>${v[1]}</y><z>${v[2]}</z></coordinates></vertex>`).join('')}</vertices><volume>${F.map((f) => `<triangle><v1>${f[0]}</v1><v2>${f[1]}</v2><v3>${f[2]}</v3></triangle>`).join('')}</volume></mesh></object></amf>`;
function lwo(): Uint8Array {
  const b: number[] = [], u16 = (v: number) => [v >> 8, v & 255], u32 = (v: number) => [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255], f32 = (v: number) => [...new Uint8Array(new Float32Array([v]).buffer)].reverse(), id = (s: string) => [...s].map((c) => c.charCodeAt(0));
  const chunk = (n: string, d: number[]) => { b.push(...id(n), ...u32(d.length), ...d, ...(d.length & 1 ? [0] : [])); };
  chunk('TAGS', [...id('Default'), 0]); chunk('LAYR', [...u16(0), ...u16(0), ...f32(0), ...f32(0), ...f32(0), ...id('Cube'), 0, 0]);
  chunk('PNTS', V.flatMap((v) => v.flatMap(f32))); chunk('POLS', [...id('FACE'), ...F.flatMap((f) => [...u16(3), ...f.flatMap(u16)])]); chunk('PTAG', [...id('SURF'), ...F.flatMap((_, i) => [...u16(i), ...u16(0)])]);
  chunk('SURF', [...id('Default'), 0, 0, 0]);
  return Uint8Array.from([...id('FORM'), ...u32(b.length + 4), ...id('LWO2'), ...b]);
}
async function rhino(): Promise<Files> {
  const { createRequire } = await import('node:module'), r = await createRequire(root + 'package.json')('rhino3dm')(), d = new r.File3dm(), m = new r.Mesh(), vs = m.vertices, fs = m.faces, field = d.settings;
  for (const v of V) vs.add(v[0], v[1], v[2]); for (const f of F) fs.addFace(f[0], f[1], f[2]);
  d.objects.addMesh(m, null); field.modelUnitSystem = r.UnitSystem.Feet; return one('cube.3dm', new Uint8Array(d.toByteArray()));
}
const X = `xof 0303txt 0032\nMesh cube {\n8;\n${V.map((v) => v.map((c) => c.toFixed(1)).join(';') + ';').join(',\n')};\n12;\n${F.map((f) => `3;${f.join(',')};`).join(',\n')};\n}\n`;
const AC = `AC3Db\nMATERIAL "m" rgb 1 1 1 amb 1 1 1 emis 0 0 0 spec 0 0 0 shi 0 trans 0\nOBJECT world\nkids 1\nOBJECT poly\nname "cube"\nnumvert 8\n${verts}\nnumsurf 12\n${F.map((f) => `SURF 0x20\nmat 0\nrefs 3\n${f.map((i) => `${i} 0 0`).join('\n')}`).join('\n')}\nkids 0\n`;
const NFF = `nff\nversion 2.0\nviewpos 0 0 0\ncube\n8\n${verts}\n12\n${F.map((f) => `3 ${f.join(' ')} 0xfff`).join('\n')}\n`;

const curve = (p: number[][]) => new CatmullRomCurve3(p.map(([x, y, z]) => new Vector3(x, y, z)));
const tube = (r: number, ...p: number[][]) => new TubeGeometry(curve(p), 24, r, 10);
const mobius = (): BufferGeometry => {
  const P: number[] = [], I: number[] = [], n = 96;
  for (let i = 0; i <= n; i++) for (const s of [-0.3, 0.3]) { const a = (i / n) * 2 * Math.PI, r = 1 + s * Math.cos(a / 2); P.push(r * Math.cos(a), r * Math.sin(a), s * Math.sin(a / 2)); }
  for (let i = 0; i < n; i++) I.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
  const q = new BufferGeometry().setAttribute('position', new BufferAttribute(Float32Array.from(P), 3)); q.setIndex(I); return q;
};
const sheet = (w: number, h: number): BufferGeometry => new BufferGeometry().setAttribute('position', new BufferAttribute(Float32Array.from([0, 0, 0, w, 0, 0, w, 0, h, 0, 0, 0, w, 0, h, 0, 0, h]), 3));
const letters = (): Group => group(...([[0, 0, 0.2, 1], [0.35, 0, 0.2, 1], [0.17, 0, 0.2, 0.2], [0.8, 0, 0.2, 1], [1.2, 0.4, 0.6, 0.2], [1.2, -0.4, 0.6, 0.2]] as const).map(([x, y, w, h]) => ['Text', new BoxGeometry(w, h, 0.15), x, y] as [string, BufferGeometry, number, number]));
/** A 10-million-triangle scan, written straight to STL bytes. */
function scan(): Uint8Array {
  const nu = 2500, nv = 2000, b = new Uint8Array(84 + 50 * nu * nv * 2), v = new DataView(b.buffer), s = new Float32Array((nu + 1) * (nv + 1) * 3); v.setUint32(80, nu * nv * 2, true);
  for (let j = 0, k = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const a = (2 * Math.PI * i) / nu, t = (Math.PI * j) / nv, r = 0.5 + 0.02 * Math.sin(9 * a) * Math.sin(7 * t); s[k++] = r * Math.sin(t) * Math.cos(a); s[k++] = r * Math.sin(t) * Math.sin(a); s[k++] = r * Math.cos(t); }
  let o = 84; for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const p = j * (nu + 1) + i; for (const t of [[p, p + nu + 1, p + 1], [p + 1, p + nu + 1, p + nu + 2]]) { for (let c = 0; c < 3; c++) for (let a = 0; a < 3; a++) v.setFloat32(o + 12 + 12 * c + 4 * a, s[3 * t[c]! + a]!, true); o += 50; } }
  return b;
}
const ply = (geo: BufferGeometry): Files => one('m.ply', strToU8(String(new PLYExporter().parse(group(['m', geo]), () => {}, {}))));
const cloud = (): Files => { const r = rnd(5), p = Array.from({ length: 20000 }, () => { const z = 2 * r() - 1, a = 2 * Math.PI * r(), q = Math.sqrt(1 - z * z); return `${(q * Math.cos(a)).toFixed(5)} ${(q * Math.sin(a)).toFixed(5)} ${z.toFixed(5)}`; }); return one('scan.ply', `ply\nformat ascii 1.0\nelement vertex ${p.length}\nproperty float x\nproperty float y\nproperty float z\nend_header\n${p.join('\n')}\n`); };
const ball = () => new SphereGeometry(0.5, 48, 32), egg = () => ball().scale(3, 1, 1), pick = rnd(3);

export const caseByName = (n: string): Case => CASES.find((c) => c.name === n)!;
export const CASES: Case[] = [
  // Formats read directly
  STL('stl', () => group(['Ball', egg()])),
  { name: 'stl, text', files: () => one('a.stl', new STLExporter().parse(group(['Ball', egg()])) as string) },
  { name: 'obj', files: () => one('a.obj', obj(group(['Ball', egg()]))), via: 'three' },
  { name: 'glb', files: async () => one('a.glb', await glb(group(['Ball', egg()]))), via: 'three' },
  { name: 'glb, draco', files: disk('draco.glb', made + 'draco.glb'), via: 'three' },
  { name: 'ply', files: () => ply(egg()), via: 'three' },
  { name: 'fbx', files: disk('pair.fbx', made + 'pair.fbx'), via: 'three' },
  { name: '3mf in inches', files: () => one('a.3mf', mf3()), via: 'three', length: 0.0762 },
  { name: 'dae in centimetres', files: () => one('a.dae', DAE), via: 'three', length: 3 },
  { name: 'kmz', files: () => one('a.kmz', zipSync({ 'doc.kml': strToU8('<?xml version="1.0"?><kml><Placemark><Model><Link><href>models/a.dae</href></Link></Model></Placemark></kml>'), 'models/a.dae': strToU8(DAE) })), via: 'three' },
  { name: '3ds', files: lib('assimpjs/examples/testfiles/cube_with_materials.3ds'), via: 'three' },
  { name: 'usda', files: disk('pair.usda', made + 'pair.usda'), via: 'three' },
  { name: 'usdc', files: disk('pair.usdc', made + 'pair.usdc'), via: 'three' },
  { name: 'usdz', files: () => one('a.usdz', zipSync({ 'a.usdc': new Uint8Array(readFileSync(made + 'pair.usdc')) }, { level: 0 })), via: 'three' },
  { name: 'wrl', files: () => one('a.wrl', `#VRML V2.0 utf8\nShape { geometry IndexedFaceSet { coord Coordinate { point [ ${V.map((v) => v.join(' ')).join(', ')} ] } coordIndex [ ${F.map((f) => [...f, -1].join(', ')).join(', ')} ] } }\n`), via: 'three' },
  { name: 'amf in metres', files: () => one('a.amf', AMF), via: 'three', length: 3 },
  { name: 'lwo', files: () => one('a.lwo', lwo()), via: 'three' },
  { name: 'vtk', files: () => one('a.vtk', `# vtk DataFile Version 3.0\ncube\nASCII\nDATASET POLYDATA\nPOINTS 8 float\n${verts}\nPOLYGONS 12 48\n${F.map((f) => `3 ${f.join(' ')}`).join('\n')}\n`), via: 'three' },
  // CAD
  { name: 'step', files: occt('cax-if/as1_pe_203.stp'), via: 'occt' },
  { name: 'iges, 10 mm', files: occt('cube-10x10mm/Cube 10x10.igs'), via: 'occt', length: 0.01 },
  { name: 'brep', files: occt('cax-if-brep/as1_pe_203.brep'), via: 'occt' },
  { name: '3dm in feet', files: rhino, via: 'rhino', length: 3 * 0.3048 },
  // Only Assimp reads these
  { name: 'off', files: () => one('a.off', `OFF\n8 12 0\n${verts}\n${F.map((f) => `3 ${f.join(' ')}`).join('\n')}\n`), via: 'assimp' },
  { name: 'x', files: () => one('a.x', X), via: 'assimp' },
  { name: 'ac', files: () => one('a.ac', AC), via: 'assimp' },
  { name: 'dxf', files: () => one('a.dxf', ['0', 'SECTION', '2', 'ENTITIES', ...F.flatMap((f) => ['0', '3DFACE', '8', 'body', ...[...f, f[2]!].flatMap((v, k) => V[v]!.flatMap((c, a) => [String(10 * (a + 1) + k), c.toFixed(1)]))]), '0', 'ENDSEC', '0', 'EOF', ''].join('\n')), via: 'assimp' },
  { name: 'nff', files: () => one('a.nff', NFF), via: 'assimp' },
  ...(hasBlender ? [{ name: 'blend', files: disk('pair.blend', made + 'pair.blend'), via: 'blender' }, { name: 'abc', files: disk('pair.abc', made + 'pair.abc'), via: 'blender' }] : []),
  // Shapes
  STL('cube', () => group(['Cube', new BoxGeometry(1, 1, 1)])),
  STL('thin wing', () => group(['Wing', new BoxGeometry(1, 8, 0.03)])),
  STL('tower', () => group(['Tower', new BoxGeometry(20, 20, 120)])),
  STL('bicycle frame', () => group(['Frame', tube(0.02, [0, 0, 0.35], [0.4, 0, 0.35], [0.6, 0, 0.8])], ['Frame2', tube(0.02, [0, 0, 0.35], [0.3, 0, 0.8], [0.6, 0, 0.8])], ['Wheel front', new TorusGeometry(0.33, 0.02, 10, 40).rotateX(Math.PI / 2), 0.9, 0, 0.33], ['Wheel rear', new TorusGeometry(0.33, 0.02, 10, 40).rotateX(Math.PI / 2), 0, 0, 0.33])),
  STL('drone with thin arms', () => group(['Hub', new BoxGeometry(0.1, 0.1, 0.05)], ...[0, 1, 2, 3].map((i) => [`Arm${i}`, new BoxGeometry(0.4, 0.01, 0.01).rotateZ(Math.PI / 4 + (i * Math.PI) / 2)] as [string, BufferGeometry]))),
  STL('chair', () => group(['Seat', new BoxGeometry(0.5, 0.5, 0.04), 0, 0, 0.45], ['Back', new BoxGeometry(0.04, 0.5, 0.5), 0.23, 0, 0.7], ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => ['Leg', new BoxGeometry(0.04, 0.04, 0.45), x! * 0.22, y! * 0.22, 0.22] as [string, BufferGeometry, number, number, number]))),
  STL('tree-like', () => group(['Trunk', new CylinderGeometry(0.15, 0.25, 3, 12).rotateX(Math.PI / 2), 0, 0, 1.5], ...Array.from({ length: 14 }, (_, i) => ['Leaf', new IcosahedronGeometry(0.6, 1), Math.cos(i * 2.4), Math.sin(i * 2.4), 3 + i * 0.12] as [string, BufferGeometry, number, number, number]))),
  STL('text', letters), STL('torus', () => group(['Torus', new TorusGeometry(1, 0.3, 24, 48)])), STL('mobius strip', () => group(['Strip', mobius()])),
  // Broken geometry
  STL('single zero-thickness sheet', () => group(['Sheet', sheet(1, 1)])),
  STL('open shell', () => group(['Shell', new SphereGeometry(0.5, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2)])),
  STL('20% of triangles removed', () => group(['Holes', tris(ball(), () => pick() > 0.2)])),
  STL('flipped normals', () => group(['Flipped', tris(ball(), () => true, (t) => t % 3 === 0)])),
  STL('self-intersecting', () => group(['A', ball()], ['B', new BoxGeometry(0.8, 0.8, 0.8), 0.3, 0.2, 0.1], ['C', new TorusGeometry(0.5, 0.2, 16, 32), 0.2])),
  { name: '500 loose pieces', files: () => { const r = rnd(9); return one('bits.obj', obj(group(...Array.from({ length: 500 }, (_, i) => [`bit${i}`, new BoxGeometry(0.1, 0.1, 0.1), 3 * r(), 2 * r(), 2 * r()] as [string, BufferGeometry, number, number, number])))); } },
  STL('nested shells', () => group(['Outer', ball()], ['Inner', new SphereGeometry(0.3)], ['Core', new BoxGeometry(0.2, 0.2, 0.2)])),
  { name: 'point cloud', files: cloud, note: /approximate surface/ },
  { name: 'scan with 10 million triangles', files: () => one('scan.stl', scan()) },
  { name: 'floor and backdrop', files: () => one('scene.obj', obj(group(['Statue', ball(), 0, 0.5, 0], ['Floor', new BoxGeometry(8, 0.01, 8)], ['Backdrop', new BoxGeometry(8, 5, 0.01), 0, 2.5, -4]))), hides: 2 },
  { name: 'rigged character', files: disk('rigged.glb', made + 'rigged.glb'), note: /Animated/ },
  { name: 'missing units', files: () => one('car body.obj', obj(group(['Car body', new BoxGeometry(4500, 1300, 1800)]))), length: 4.5 },
  { name: '2 cm object', files: async () => one('small.glb', await glb(group(['Bead', new SphereGeometry(0.01, 32, 24)]))), length: 0.02 },
  { name: '300 m object', files: async () => one('big.glb', await glb(group(['Tower', new BoxGeometry(40, 300, 40)]))), length: 300 },
  { name: 'wrong file extension', files: () => one('model.obj', stl(group(['Ball', ball()]))), via: 'three' },
  { name: 'zip with separate textures', files: () => one('kit.zip', zipSync({ 'kit/model.obj': strToU8('mtllib model.mtl\n' + obj(group(['Ball', ball()]))), 'kit/model.mtl': strToU8('newmtl a\nmap_Kd skin.png\n'), 'kit/skin.png': new Uint8Array([137, 80, 78, 71]), '__MACOSX/._model.obj': new Uint8Array(9) })) },
  { name: 'zip inside a zip', files: () => one('site.zip', zipSync({ 'source/model.zip': zipSync({ 'model.stl': stl(group(['Ball', ball()])) }), 'textures/skin.png': new Uint8Array([137, 80, 78, 71]) })), via: 'three' },
  { name: 'zip with several models', files: () => one('set.zip', zipSync({ 'a.stl': stl(group(['Ball', ball()])), 'b.stl': stl(group(['Box', new BoxGeometry(1, 1, 1)])) })), note: /There are 2 model files here\. This is a\.stl\./ },
  // Must explain, not crash
  { name: 'empty file', files: () => one('a.stl', new Uint8Array()), fails: 'empty' },
  { name: 'cut short', files: () => one('a.stl', stl(group(['Ball', ball()])).slice(0, 60)), fails: 'damaged' },
  { name: 'random bytes', files: () => { const r = rnd(1); return one('a.glb', Uint8Array.from({ length: 5000 }, () => 256 * r())); }, fails: 'damaged' },
  { name: 'damaged zip', files: () => one('a.zip', zipSync({ 'a.obj': strToU8(obj(group(['Ball', ball()]))) }).slice(0, 200)), fails: 'damaged' },
  { name: 'zip with a password', files: () => { const z = zipSync({ 'a.stl': stl(group(['Ball', ball()])) }), v = new DataView(z.buffer); v.setUint16(6, 1, true); v.setUint16(v.getUint32(z.length - 6, true) + 8, 1, true); return one('a.zip', z); }, fails: 'closed' },
  { name: 'zip of closed files', files: () => one('a.zip', zipSync({ 'a.sldprt': new Uint8Array(4000).fill(17), 'b.sldprt': new Uint8Array(4000).fill(17) })), fails: 'closed' },
  { name: 'closed: skp that is a zip inside', files: () => one('a.skp', zipSync({ 'model.dat': new Uint8Array(99) })), fails: 'closed' },
  { name: 'zip of pictures', files: () => one('a.zip', zipSync({ 'a.png': new Uint8Array(9), '.DS_Store': new Uint8Array(9) })), fails: 'no-shape' },
  { name: 'picture', files: () => one('a.png', new Uint8Array([137, 80, 78, 71, 1, 2, 3])), fails: 'no-shape' },
  ...['sldprt', 'SLDASM', 'CATPart', 'f3d', 'prt', 'skp', 'x_t'].map((e): Case => ({ name: `closed: ${e}`, files: () => one(`part.${e}`, new Uint8Array(4000).fill(17)), fails: 'closed' })),
  { name: 'closed: ipt', files: occt('cube-10x10mm/Cube 10x10.ipt'), fails: 'closed' },
];
