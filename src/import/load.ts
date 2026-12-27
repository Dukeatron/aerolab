// Opens any model file: direct loaders, then CAD, then Assimp, then Blender (SPEC 4.1). Runs only in the import helper.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { AnimationMixer, type BufferGeometry, type InstancedMesh, Matrix4, type Mesh, type Object3D, type Points, Vector3 } from 'three';
import { AMFLoader } from 'three/examples/jsm/loaders/AMFLoader.js';
import { ColladaLoader } from 'three/examples/jsm/loaders/ColladaLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KMZLoader } from 'three/examples/jsm/loaders/KMZLoader.js';
import { LWOLoader } from 'three/examples/jsm/loaders/LWOLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { TDSLoader } from 'three/examples/jsm/loaders/TDSLoader.js';
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js';
import { USDLoader } from 'three/examples/jsm/loaders/USDLoader.js';
import { VRMLLoader } from 'three/examples/jsm/loaders/VRMLLoader.js';
import { VTKLoader } from 'three/examples/jsm/loaders/VTKLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { CAD, closedFormat, detect, DIRECT, extension } from './detect';
import { installDom, offline } from './dom';
import { InlineDraco } from './draco';
import { type Files, ImportError, type ImportedModel, type Part } from './types';
import { aside, skippedNote, unpack } from './unpack';

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface LoadOptions {
  /** CAD tessellation: smaller is finer. Ratio of the model's size. */
  deflection?: number;
  /** Seconds into the first animation. */
  time?: number;
  /** Where to resolve the WASM packages from. */
  require?: NodeJS.Require;
  /** The Draco decoder script, when it is not in node_modules. */
  draco?: string;
  /** Overrides the Blender location. Null disables it. */
  blender?: string | null;
  /** When to give up on Blender, in ms since 1970. The helper is ended at 180 s and could not clean up after that. */
  until?: number;
}
const BLENDER = '/Applications/Blender.app/Contents/MacOS/Blender';
const text = (b: Uint8Array): string => new TextDecoder().decode(b);
const own = (b: Uint8Array): ArrayBuffer => b.slice().buffer;
/** The VTK loader always reads 250 bytes of header, and throws on files shorter than that. */
const padded = (b: Uint8Array): Uint8Array => { if (b.length >= 256) return b; const o = new Uint8Array(256).fill(10); o.set(b); return o; };
/** rhino3dm exposes these as properties in some versions and as methods in others. */
const field = (o: any, k: string): any => (typeof o[k] === 'function' ? o[k]() : o[k]);
/** Every entry of a rhino3dm table, by whichever access that version offers. */
function items(t: any): any[] {
  const n = field(t, 'count') as number;
  if (typeof t.get === 'function') return Array.from({ length: n }, (_, i) => t.get(i));
  if (typeof t[Symbol.iterator] === 'function') return [...t];
  const it = field(t, 'iterator'), out: any[] = [];
  if (it && typeof it[Symbol.iterator] === 'function') return [...it];
  for (let r = it?.next?.(); r && !r.done && out.length < n; r = it.next()) out.push(r.value);
  if (out.length !== n) throw new Error('This rhino3dm version lists objects in an unknown way');
  return out;
}
const base = (p: string): string => p.split(/[\\/]/).pop()!.toLowerCase();
const folders = (p: string): string[] => p.toLowerCase().split(/[\\/]/).slice(0, -1);
/** The files that belong with a model, nearest folder first: two models may each have their own scene.bin. */
function nearest(files: Files, name: string): Files {
  const home = folders(name), away = (p: string): number => { const f = folders(p); let k = 0; while (k < f.length && f[k] === home[k]) k++; return home.length + f.length - 2 * k; };
  return new Map([...files].map((f) => ({ f, d: away(f[0]) })).sort((a, b) => a.d - b.d).map((q) => q.f));
}
/** A file that a model refers to: at the path it gives, or else the nearest one with that name. */
function companion(near: Files, name: string, url: string): Uint8Array | undefined {
  const path = name.split(/[\\/]/).slice(0, -1); for (const s of url.split(/[\\/]/)) if (s === '..') path.pop(); else if (s && s !== '.') path.push(s);
  const exact = path.join('/'), want = base(url); if (near.has(exact)) return near.get(exact);
  let found: Uint8Array | undefined; for (const [n, b] of near) { if (n.toLowerCase() === exact.toLowerCase()) return b; if (!found && base(n) === want) found = b; }
  return found;
}
/** One file per bare name, for readers that take a flat list. */
const flat = (near: Files): Files => { const out: Files = new Map(); for (const [n, b] of near) if (!out.has(base(n))) out.set(base(n), b); return out; };

/** World-space triangles of everything in a three.js scene, with instances and skeletons applied. */
export function flatten(root: Object3D): Part[] {
  root.updateMatrixWorld(true);
  const parts: Part[] = [], v = new Vector3(), m = new Matrix4();
  root.traverse((o) => {
    const mesh = o as Mesh & Partial<InstancedMesh>, points = (o as Points).isPoints === true;
    if (!mesh.isMesh && !points) return;
    const g = mesh.geometry as BufferGeometry, pos = g?.getAttribute('position');
    if (!pos?.count) return;
    let name = ''; for (let p: Object3D | null = o; p && !name; p = p.parent) name = p.name;
    const copies = mesh.isInstancedMesh ? mesh.count! : 1, index = g.index ? Uint32Array.from(g.index.array) : null;
    for (let c = 0; c < copies; c++) {
      m.copy(o.matrixWorld);
      if (mesh.isInstancedMesh) { const i = new Matrix4(); mesh.getMatrixAt!(c, i); m.multiply(i); }
      const out = new Float32Array(pos.count * 3);
      for (let k = 0; k < pos.count; k++) {
        if (points) v.fromBufferAttribute(pos, k); else mesh.getVertexPosition(k, v);
        v.applyMatrix4(m); out[3 * k] = v.x; out[3 * k + 1] = v.y; out[3 * k + 2] = v.z;
      }
      parts.push({ name: name || `Part ${parts.length + 1}`, positions: out, index, ...(points ? { points: true } : {}) });
    }
  });
  return parts;
}

function pose(root: Object3D, clips: any[] | undefined, time: number, notes: string[]): void {
  if (!clips?.length) return;
  const mixer = new AnimationMixer(root); mixer.clipAction(clips[0]).play(); mixer.setTime(time);
  notes.push(`Animated model, held at ${time.toFixed(2)} s of ${Number(clips[0].duration).toFixed(2)} s.`);
}

async function direct(name: string, kind: string, data: Uint8Array, files: Files, o: LoadOptions): Promise<ImportedModel> {
  const notes: string[] = [], manager = offline();
  // Companion files come from the dropped folder or archive. Anything else resolves to an empty file, never the network.
  manager.setURLModifier((url) => {
    if (/^(data|blob):/.test(url)) return url;
    let path = url; try { path = decodeURIComponent(url); } catch { /* a bare % in a file name */ }
    const b = companion(files, name, path); return `data:application/octet-stream;base64,${b ? Buffer.from(b).toString('base64') : ''}`;
  });
  const geom = (g: BufferGeometry, up: 'y' | 'z' | null): ImportedModel => {
    const pos = g.getAttribute('position');
    if (!pos?.count) return { parts: [], unit: null, up, format: kind, via: 'three', notes };
    const positions = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) { positions[3 * i] = pos.getX(i); positions[3 * i + 1] = pos.getY(i); positions[3 * i + 2] = pos.getZ(i); }
    const index = g.index ? Uint32Array.from(g.index.array) : null, points = kind === 'ply' && !index;
    return { parts: [{ name: 'Model', positions, index, ...(points ? { points } : {}) }], unit: null, up, format: kind, via: 'three', notes };
  };
  const scene = (r: Object3D, unit: number | null, up: 'y' | 'z' | null): ImportedModel => ({ parts: flatten(r), unit, up, format: kind, via: 'three', notes });
  const TO_M: Record<string, number> = { micron: 1e-6, millimeter: 1e-3, centimeter: 1e-2, inch: 0.0254, foot: 0.3048, feet: 0.3048, meter: 1 };
  switch (kind) {
    case 'stl': return geom(new STLLoader().parse(own(data)), 'z');
    case 'ply': return geom(new PLYLoader().parse(own(data)), null);
    case 'vtk': return geom((new VTKLoader() as any).parse(own(padded(data))), null);
    case 'obj': return scene(new OBJLoader(manager).parse(text(data)), null, null);
    case 'fbx': {
      const r = new FBXLoader(manager).parse(own(data), ''); pose(r, r.animations, o.time ?? 0, notes);
      const f = Number(r.userData.unitScaleFactor); return scene(r, f > 0 ? f / 100 : null, 'y');
    }
    case '3ds': return scene(new TDSLoader(manager).parse(own(data), ''), null, 'z');
    case 'dae': { const c = new ColladaLoader(manager).parse(text(data), '') as any; pose(c.scene, c.scene.animations, o.time ?? 0, notes); return scene(c.scene, 1, 'y'); }
    case 'kmz': return scene((new KMZLoader(manager).parse(own(data)) as any).scene, 1, 'y');
    case 'wrl': return scene(new VRMLLoader(manager).parse(text(data), ''), null, 'y');
    case 'lwo': { const l = new LWOLoader(manager).parse(own(data), '', 'model'); const { Group } = await import('three'); const g = new Group(); g.add(...l.meshes); return scene(g, 1, 'y'); }
    case 'usda': case 'usdc': case 'usdz': {
      const r = new USDLoader(manager).parse(kind === 'usda' ? text(data) : own(data)) as Object3D;
      return scene(r, r.scale.x !== 1 ? 1 : null, 'y'); // the loader turns Z-up files and applies metersPerUnit
    }
    case '3mf': {
      const xml = Object.entries(unzipSync(data, { filter: (f) => /\.model$/i.test(f.name) }))[0], u = xml && /<model[^>]*\bunit="(\w+)"/.exec(text(xml[1]))?.[1];
      return scene(new ThreeMFLoader(manager).parse(own(data)), TO_M[u ?? 'millimeter'] ?? 1e-3, 'z');
    }
    case 'amf': return scene(new AMFLoader(manager).parse(own(data)), 1e-3, 'z'); // the loader converts to millimetres
    case 'glb': case 'gltf': {
      const l = new GLTFLoader(manager); l.setDRACOLoader(new InlineDraco(o.require, o.draco) as any); l.setMeshoptDecoder(MeshoptDecoder as any);
      // Images do not affect the air. Dropping them avoids needing a browser's image decoder.
      l.register((p: any) => ({ name: 'NoImages', loadTexture: async () => null, beforeRoot: async () => { p.json.textures = p.json.textures?.map(() => ({})); } }) as any);
      const r = await l.parseAsync(kind === 'glb' ? own(data) : text(data), ''); pose(r.scene, r.animations, o.time ?? 0, notes);
      return scene(r.scene, 1, 'y');
    }
  }
  throw new Error(`No direct loader for ${kind}`);
}

async function cad(kind: string, data: Uint8Array, o: LoadOptions, req: NodeJS.Require): Promise<ImportedModel> {
  const notes: string[] = [];
  if (kind === '3dm') {
    const r = await req('rhino3dm')(), doc = r.File3dm.fromByteArray(data), parts: Part[] = [];
    if (!doc) throw new Error('Not a readable Rhino file');
    const SCALE: Record<number, number> = { 1: 1e-6, 2: 1e-3, 3: 1e-2, 4: 1, 5: 1e3, 7: 2.54e-5, 8: 0.0254, 9: 0.3048, 10: 1609.344, 14: 0.1, 15: 10, 16: 100, 19: 0.9144 };
    const us = field(doc, 'settings').modelUnitSystem, objs = items(field(doc, 'objects')); let bare = 0;
    for (const ob of objs) {
      const g = field(ob, 'geometry'), meshes: any[] = [];
      if (g instanceof r.Mesh) meshes.push(g);
      else if (g instanceof r.Extrusion) { const m = g.getMesh(r.MeshType.Any); if (m) meshes.push(m); }
      else if (g instanceof r.SubD) { g.subdivide(3); meshes.push(r.Mesh.createFromSubDControlNet(g)); }
      else if (g instanceof r.Brep) { for (const f of items(field(g, 'faces'))) { const m = f.getMesh(r.MeshType.Any); if (m) meshes.push(m); else bare++; } }
      for (const m of meshes) {
        const j = m.toThreejsJSON().data; if (!j?.attributes?.position) continue;
        parts.push({ name: field(ob, 'attributes').name || `Part ${parts.length + 1}`, positions: Float32Array.from(j.attributes.position.array), index: j.index ? Uint32Array.from(j.index.array) : null });
      }
    }
    if (bare) notes.push(`${bare} Rhino surfaces have no saved mesh. In Rhino, use a shaded view and save again to include them.`);
    return { parts, unit: SCALE[us?.value ?? us] ?? null, up: 'z', format: kind, via: 'rhino', notes };
  }
  const occt = await req('occt-import-js')(), q = { linearUnit: 'meter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: o.deflection ?? 0.001, angularDeflection: 0.35 };
  const r = kind === 'step' ? occt.ReadStepFile(data, q) : kind === 'iges' ? occt.ReadIgesFile(data, q) : occt.ReadBrepFile(data, q);
  if (!r.success) throw new Error('The CAD reader could not open this file');
  return { parts: r.meshes.map((m: any, i: number): Part => ({ name: m.name || `Part ${i + 1}`, positions: Float32Array.from(m.attributes.position.array.flat()), index: Uint32Array.from(m.index.array.flat()) })),
    unit: kind === 'brep' ? null : 1, up: 'z', format: kind, via: 'occt', notes };
}

async function assimp(name: string, data: Uint8Array, files: Files, kind: string, req: NodeJS.Require): Promise<ImportedModel> {
  const a = await req('assimpjs')(), list = new a.FileList();
  const clean = base(name), ext = extension(clean);
  list.AddFile(ext === kind || !kind ? clean : `${clean}.${kind}`, data);
  for (const [n, b] of flat(files)) if (n !== clean) list.AddFile(n, b);
  const r = a.ConvertFileList(list, 'assjson');
  if (!r.IsSuccess() || !r.FileCount()) throw new Error(`Assimp: ${r.GetErrorCode?.() ?? 'could not open the file'}`);
  const j = JSON.parse(text(r.GetFile(0).GetContent())) as any, parts: Part[] = [];
  const walk = (n: any, m: Matrix4): void => {
    const w = m.clone(); if (n.transformation) w.multiply(new Matrix4().fromArray(n.transformation).transpose());
    for (const i of n.meshes ?? []) {
      const g = j.meshes[i], p = Float32Array.from(g.vertices as number[]), v = new Vector3(), tri: number[] = [];
      for (let k = 0; k < p.length; k += 3) { v.set(p[k]!, p[k + 1]!, p[k + 2]!).applyMatrix4(w); p[k] = v.x; p[k + 1] = v.y; p[k + 2] = v.z; }
      for (const f of g.faces ?? []) for (let k = 2; k < f.length; k++) tri.push(f[0], f[k - 1], f[k]);
      if (tri.length || !g.faces?.length) parts.push({ name: n.name || g.name || `Part ${parts.length + 1}`, positions: p, index: tri.length ? Uint32Array.from(tri) : null, ...(tri.length ? {} : { points: true }) });
    }
    for (const c of n.children ?? []) walk(c, w);
  };
  walk(j.rootnode, new Matrix4());
  return { parts, unit: null, up: null, format: kind || ext, via: 'assimp', notes: [] };
}

/** Exports through the user's own Blender, with scripts in the file disabled. */
async function blender(name: string, data: Uint8Array, files: Files, o: LoadOptions): Promise<ImportedModel | null> {
  const app = o.blender === undefined ? BLENDER : o.blender;
  const left = Math.min(120_000, (o.until ?? Infinity) - Date.now());
  if (!app || !existsSync(app) || left < 1000) return null;
  const dir = await mkdtemp(join(tmpdir(), 'aerolab-blender-'));
  try {
    const src = join(dir, base(name)), out = join(dir, 'aerolab-export.glb');
    for (const [n, b] of flat(files)) await writeFile(join(dir, n), b);
    await writeFile(src, data);
    const ext = extension(name), read = ext === 'blend' ? 'pass' : ext === 'abc' ? 'bpy.ops.wm.read_homefile(use_empty=True)\nbpy.ops.wm.alembic_import(filepath=a[0], as_background_job=False)' : 'raise SystemExit(3)';
    const py = `import bpy,sys\na=sys.argv[sys.argv.index("--")+1:]\n${read}\nbpy.ops.export_scene.gltf(filepath=a[1],export_format="GLB",export_apply=True,export_materials="NONE",export_animations=False)`;
    const args = ['--background', '--factory-startup', '--disable-autoexec', ...(ext === 'blend' ? [src] : []), '--python-exit-code', '4', '--python-expr', py, '--', src, out];
    await new Promise<void>((ok, bad) => execFile(app, args, { timeout: left, killSignal: 'SIGKILL', maxBuffer: 1 << 26 }, (e) => (e ? bad(e) : ok())));
    const m = await direct(out, 'glb', new Uint8Array(await readFile(out)), new Map(), o);
    return { ...m, format: ext, via: 'blender' };
  } finally { await rm(dir, { recursive: true, force: true }); }
}

function usable(m: ImportedModel): boolean {
  m.parts = m.parts.filter((p) => {
    for (let i = 0; i < p.positions.length; i++) if (!Number.isFinite(p.positions[i]!)) p.positions[i] = 0;
    return p.positions.length >= (p.points ? 3 : 9);
  });
  return m.parts.length > 0;
}
const RANK = [...CAD, 'glb', 'gltf', 'fbx', 'usdz', 'usdc', 'usda', '3mf', 'dae', 'blend', 'obj', 'lwo', '3ds', 'wrl', 'ply', 'stl', 'amf', 'vtk'];

/** Opens a set of files that belong together: one model, a folder, or an archive. */
export async function loadModel(files: Files, options: LoadOptions = {}): Promise<ImportedModel> {
  const o = { until: Date.now() + 165_000, ...options };
  installDom();
  const req = o.require ?? createRequire(import.meta.url), { files: all, zipped, skipped } = unpack(files), problem = skipped.find((q) => !aside(q.path))?.why;
  if (skipped.length && ![...all.values()].some((b) => b.length)) throw problem ?? skipped[0]!.why;
  if (![...all.values()].some((b) => b.length)) throw new ImportError('empty', 'This file is empty.', 'Export or download the model again.');
  const ranked = [...all].filter(([, b]) => b.length).map(([n, b]) => ({ n, b, kind: detect(n, b) }))
    .filter((f) => !/^(mtl|bin|png|jpe?g|tga|dds|tiff?|bmp|webp|hdr|txt|md|pdf|html?)$/.test(f.kind))
    .sort((a, b) => (RANK.indexOf(a.kind) + 1 || 99) - (RANK.indexOf(b.kind) + 1 || 99) || b.b.length - a.b.length);
  if (!ranked.length) throw problem ?? new ImportError('no-shape', 'There is no 3D shape in this file.', 'Drop a 3D model, such as STL, OBJ, GLB or STEP.');
  const models = ranked.filter((f) => DIRECT.includes(f.kind) || CAD.includes(f.kind) || f.kind === 'blend');
  let opened = false, shut: ImportError | null = null;
  for (const f of ranked) {
    const near = nearest(all, f.n);
    const tries: (() => Promise<ImportedModel | null>)[] = [];
    if (DIRECT.includes(f.kind)) tries.push(() => direct(f.n, f.kind, f.b, near, o));
    if (CAD.includes(f.kind)) tries.push(() => cad(f.kind, f.b, o, req));
    const closed = closedFormat(f.n);
    if (closed && !DIRECT.includes(f.kind) && !CAD.includes(f.kind)) { shut ??= closed; continue; }
    if (f.kind !== 'blend') tries.push(() => assimp(f.n, f.b, near, f.kind, req));
    tries.push(() => blender(f.n, f.b, near, o));
    for (const t of tries) {
      try { const m = await t(); if (m) { opened = true; if (usable(m)) {
        if (models.length > 1 && models.some((q) => zipped.has(q.n))) m.notes.push(`There are ${models.length} model files here. This is ${f.n.split('/').pop()}. To use another, unpack the ZIP and drop that file on its own.`);
        m.notes.push(...skippedNote(skipped));
        return m;
      } } } catch { /* the next reader may cope */ }
    }
  }
  if (ranked[0]!.kind === 'blend' && !(o.blender ?? existsSync(BLENDER))) throw new ImportError('closed', 'Opening Blender files needs Blender, which is not installed.', 'In Blender, choose File > Export > glTF 2.0 and drop the .glb file here.');
  if (!opened && (shut ?? problem)) throw shut ?? problem;
  if (opened) throw new ImportError('no-shape', 'This file opened, but there is no 3D shape in it.', 'Check that the model was included when it was exported.');
  throw new ImportError('damaged', 'This file is damaged or incomplete, so its shape could not be read.', 'Export it again, if possible as STL, GLB or STEP.');
}
