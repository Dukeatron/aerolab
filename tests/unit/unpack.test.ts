import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { BoxGeometry, SphereGeometry } from 'three';
import { expect, it, vi } from 'vitest';
import { readAll } from '../../electron/importer';
import { loadModel } from '../../src/import/load';
import { closedFormat, detect } from '../../src/import/detect';
import { ImportError } from '../../src/import/types';
import { unpack, weight } from '../../src/import/unpack';

vi.mock('electron', () => ({ app: {}, utilityProcess: {} }));
/** A glTF whose vertices are in a separate scene.bin, as downloads usually have it. */
function pair(size: number, name = ''): Record<string, Uint8Array> {
  const g = new BoxGeometry(size, size, size), p = g.getAttribute('position').array as Float32Array, i = Uint16Array.from(g.index!.array), bin = new Uint8Array(p.byteLength + i.byteLength);
  bin.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength)); bin.set(new Uint8Array(i.buffer), p.byteLength); const h = size / 2;
  const j = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }], buffers: [{ uri: 'scene.bin', byteLength: bin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: p.byteLength }, { buffer: 0, byteOffset: p.byteLength, byteLength: i.byteLength }],
    accessors: [{ bufferView: 0, componentType: 5126, count: p.length / 3, type: 'VEC3', min: [-h, -h, -h], max: [h, h, h] }, { bufferView: 1, componentType: 5123, count: i.length, type: 'SCALAR' }] };
  return { 'scene.gltf': strToU8(JSON.stringify(j)), 'scene.bin': bin };
}
const stl = (r = 1): Uint8Array => {
  const p = new SphereGeometry(r, 8, 6).toNonIndexed().getAttribute('position').array, n = p.length / 9, b = new Uint8Array(84 + 50 * n), v = new DataView(b.buffer); v.setUint32(80, n, true);
  for (let t = 0; t < n; t++) for (let k = 0; k < 9; k++) v.setFloat32(84 + 50 * t + 12 + 4 * k, p[9 * t + k]!, true); return b;
};
const top = async (files: Record<string, Uint8Array>): Promise<number> => { const m = await loadModel(new Map(Object.entries(files)), { blender: null }); return m.parts.flatMap((p) => [...p.positions]).reduce((a, b) => Math.max(a, b)); };
/** Rewrites fields of every entry in a ZIP's table of contents. */
function forge(z: Uint8Array, change: (v: DataView, at: number, i: number) => void): Uint8Array {
  const v = new DataView(z.buffer, z.byteOffset, z.byteLength), n = v.getUint16(z.length - 12, true); let at = v.getUint32(z.length - 6, true);
  for (let i = 0; i < n; i++) { change(v, at, i); at += 46 + v.getUint16(at + 28, true) + v.getUint16(at + 30, true) + v.getUint16(at + 32, true); } return z;
}

it.each([['first', 'x'.repeat(40), ''], ['second', '', 'x'.repeat(40)]])('keeps each model with its own files when two share names (%s one opened)', async (which, a, b) => {
  const car = pair(180, a), wing = pair(1.8, b), want = which === 'first' ? 90 : 0.9;
  expect(await top({ 'car.zip': zipSync(car), 'wing.zip': zipSync(wing) })).toBeCloseTo(want, 4);
  expect(await top({ 'set.zip': zipSync({ 'car.zip': zipSync(car), 'wing.zip': zipSync(wing) }) })).toBeCloseTo(want, 4);
  const sub = (d: string, f: Record<string, Uint8Array>) => Object.fromEntries(Object.entries(f).map(([k, v]) => [`${d}/${k}`, v]));
  expect(await top({ 'both.zip': zipSync({ ...sub('car', car), ...sub('wing', wing) }) })).toBeCloseTo(want, 4);
});

it('says which file was left out when another one opens', async () => {
  const z = forge(zipSync({ 'body.stl': stl(5), 'bolt.stl': stl() }), (v, at, i) => { if (i === 0) v.setUint16(at + 10, 9, true); }), m = await loadModel(new Map([['kit.zip', z]]), { blender: null });
  expect(m.notes.join(' ')).toMatch(/body\.stl was left out\. This ZIP file is packed in a way AeroLab cannot read\./);
  const n = await loadModel(new Map([['body.zip', zipSync({ 'body.stl': stl() }).slice(0, 200)], ['bolt.stl', stl()]]), { blender: null }); expect(n.notes.join(' ')).toMatch(/body\.zip was left out\. This ZIP file is damaged/);
});

it('mentions several models only when they came out of a ZIP', async () => {
  const doc = zipSync({ 'word/document.xml': strToU8('<w/>') }), m = await loadModel(new Map([['a.stl', stl()], ['b.stl', stl()], ['notes.docx', doc]]), { blender: null }); expect(m.notes).toEqual([]);
});

it('counts what entries really take, whatever size they declare', () => {
  const z = (): Uint8Array => forge(zipSync({ 'a.stl': stl(), 'b.stl': stl(), 'c.stl': stl() }, { level: 0 }), (v, at) => v.setUint32(at + 24, 0, true)), one = stl().length;
  expect(weight({ size: 10, originalSize: 0 })).toBe(10);
  const u = unpack(new Map([['x.zip', z()]]), 2 * one); expect(u.files.size).toBe(2); expect(u.skipped).toHaveLength(1); expect(u.skipped[0]!.why.message).toMatch(/too much to open at once/);
});

it('refuses a 3MF that would unpack past the limit', () => {
  const u = unpack(new Map([['x.3mf', zipSync({ '3D/3dmodel.model': strToU8('<model/>'), 'junk.bin': new Uint8Array(1e6) })]]), 5e5); expect(u.files.size).toBe(0); expect(u.skipped[0]!.why).toBeInstanceOf(ImportError);
});

it('does not take a built-in name for a private format', () => { for (const e of ['constructor', 'toString', 'valueOf']) { expect(closedFormat(`a.${e}`)).toBeNull(); expect(typeof detect(`a.${e}`, new Uint8Array(9))).toBe('string'); } });

it('ends a Blender that hangs, before the helper itself is ended, and removes its folder', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'aerolab-test-')), app = join(dir, 'blender'), log = join(dir, 'pid'); writeFileSync(app, `#!/bin/sh\necho $$ > '${log}'\nexec sleep 60\n`, { mode: 0o755 });
  const folders = (): string[] => readdirSync(tmpdir()).filter((f) => f.startsWith('aerolab-blender-')).sort(), before = folders();
  await expect(loadModel(new Map([['a.blend', strToU8('BLENDER-v300 nothing')]]), { blender: app, until: Date.now() + 2500 })).rejects.toBeInstanceOf(ImportError);
  const pid = Number(readFileSync(log, 'utf8')); expect(pid).toBeGreaterThan(1); expect(() => process.kill(pid, 0)).toThrow(); expect(folders()).toEqual(before); rmSync(dir, { recursive: true });
}, 15_000);

it('keeps folders dropped together apart, also when they have the same name', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'aerolab-test-')), at = ['a/kit', 'b/kit'].map((d) => join(dir, d)); [180, 1.8].forEach((size, i) => { mkdirSync(at[i]!, { recursive: true }); for (const [n, b] of Object.entries(pair(size, i ? '' : 'x'.repeat(40)))) writeFileSync(join(at[i]!, n), b); });
  const files = await readAll(at); expect(files).toHaveLength(4); expect(await top(Object.fromEntries(files))).toBeCloseTo(90, 4); expect(await top(Object.fromEntries(await readAll([...at].reverse())))).toBeCloseTo(90, 4);
  expect((await readAll([at[0]!])).map(([n]) => n).sort()).toEqual(['scene.bin', 'scene.gltf']); rmSync(dir, { recursive: true });
});

it('finds the right companion when names differ only in case, or a ZIP sits beside its files', async () => {
  const car = pair(180, 'x'.repeat(40)), wing = pair(1.8), big = strToU8(new TextDecoder().decode(wing['scene.gltf']).replace('scene.bin', 'Scene.bin').replace('"name":""', `"name":"${'y'.repeat(80)}"`));
  expect(await top({ 'car.zip': zipSync({ 'car.gltf': car['scene.gltf']!, 'scene.bin': car['scene.bin']! }), 'wing.zip': zipSync({ 'wing.gltf': big, 'Scene.bin': wing['scene.bin']! }) })).toBeCloseTo(0.9, 4);
  expect(await top({ 'a/scene.bin': car['scene.bin']!, 'wing/m.zip': zipSync({ 'wing.gltf': wing['scene.gltf']! }), 'wing/scene.bin': wing['scene.bin']! })).toBeCloseTo(0.9, 4);
});

it('blames the damaged model, not a picture that was left out, and ignores Windows folder entries', async () => {
  const z = forge(zipSync({ 'p.png': new Uint8Array(9), 'car.gltf': pair(1)['scene.gltf']!.slice(0, 200) }), (v, at, i) => { if (i === 0) v.setUint16(at + 10, 9, true); });
  await expect(loadModel(new Map([['kit.zip', z]]), { blender: null })).rejects.toMatchObject({ reason: 'damaged' });
  expect([...unpack(new Map([['w.zip', zipSync({ 'textures\\': new Uint8Array(0), 'm\\a.stl': stl() })]])).files.keys()]).toEqual(['m/a.stl']);
});
