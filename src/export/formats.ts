// Writers for every export format (SPEC 7.8). Pure: data in, bytes out.
import type { Value } from '../analysis/catalogue';

const enc = new TextEncoder(), utf = (s: string): Uint8Array => enc.encode(s);
type Num = Float32Array | Float64Array | Float16Array | Uint32Array | Uint16Array | Uint8Array;
const raw = (a: ArrayBufferView): Uint8Array => new Uint8Array(a.buffer as ArrayBuffer, a.byteOffset, a.byteLength);
export function join(parts: (Uint8Array | string)[]): Uint8Array { const b = parts.map((p) => (typeof p === 'string' ? utf(p) : p)), o = new Uint8Array(b.reduce((a, p) => a + p.length, 0)); let at = 0; for (const p of b) { o.set(p, at); at += p.length; } return o; }

/** Quotes a cell, and stops spreadsheets from reading text as a formula. */
const cell = (v: string | number): string => { if (typeof v === 'number') return Number.isFinite(v) ? String(v) : ''; const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function csv(head: string[], rows: (string | number)[][], notes: string[] = []): Uint8Array { return utf([...notes.map((n) => `# ${n.replace(/[\r\n]+/g, ' ')}`), head.map(cell).join(','), ...rows.map((r) => r.map(cell).join(','))].join('\n') + '\n'); }
/** Any plotted or listed value as a table. */
export function asTable(v: Value, unit: string): { head: string[]; rows: (string | number)[][] } | null {
  if (v.kind === 'table') return v; if (v.kind === 'number') return { head: [unit || 'Value', '±'], rows: [[v.value, v.error ?? '']] };
  if (v.kind === 'lines') { const same = v.lines.every((l) => l.x.length === v.lines[0]!.x.length && l.x.every((x, i) => x === v.lines[0]!.x[i])); if (same) return { head: [v.xLabel, ...v.lines.flatMap((l) => [l.name + (unit ? `, ${unit}` : ''), ...(l.low ? [`${l.name} low`, `${l.name} high`] : [])])], rows: v.lines[0]!.x.map((x, i) => [x, ...v.lines.flatMap((l) => [l.y[i]!, ...(l.low ? [l.low[i]!, l.high![i]!] : [])])]) }; return { head: ['Line', v.xLabel, unit || 'Value'], rows: v.lines.flatMap((l) => l.x.map((x, i) => [l.name, x, l.y[i]!])) }; }
  if (v.kind === 'map') return { head: [v.xLabel, v.yLabel, unit || 'Value'], rows: v.x.flatMap((x, i) => v.y.map((y, j) => [x, y, v.z[i]![j]!])) }; return null;
}
const DTYPE: Record<string, string> = { Float32Array: '<f4', Float64Array: '<f8', Float16Array: '<f2', Uint32Array: '<u4', Uint16Array: '<u2', Uint8Array: '|u1' };
export function npy(a: Num, shape: number[]): Uint8Array {
  if (shape.reduce((x, y) => x * y, 1) !== a.length) throw new Error('Shape does not match the data'); let h = `{'descr': '${DTYPE[a.constructor.name]}', 'fortran_order': False, 'shape': (${shape.join(', ')}${shape.length === 1 ? ',' : ''}), }`; h = h.padEnd(Math.ceil((h.length + 11) / 64) * 64 - 11) + '\n';
  const b = new Uint8Array(10); b.set([0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59, 1, 0]); new DataView(b.buffer).setUint16(8, h.length, true); return join([b, h, raw(a)]);
}
/** VTK image data with appended raw arrays. `comps` is 1 or 3. */
export function vti(size: readonly number[], origin: readonly number[], spacing: number, arrays: { name: string; comps: 1 | 3; data: Float32Array }[]): Uint8Array {
  let at = 0; const ext = size.map((n) => `0 ${n}`).join(' '), tags = arrays.map((a) => { const t = `<DataArray type="Float32" Name="${a.name}" NumberOfComponents="${a.comps}" format="appended" offset="${at}"/>`; at += 8 + a.data.byteLength; return t; });
  return join([`<?xml version="1.0"?>\n<VTKFile type="ImageData" version="1.0" byte_order="LittleEndian" header_type="UInt64">\n<ImageData WholeExtent="${ext}" Origin="${origin.join(' ')}" Spacing="${spacing} ${spacing} ${spacing}"><Piece Extent="${ext}"><CellData>${tags.join('')}</CellData></Piece></ImageData>\n<AppendedData encoding="raw">_`, ...arrays.flatMap((a) => [raw(BigUint64Array.of(BigInt(a.data.byteLength))), raw(a.data)]), '</AppendedData>\n</VTKFile>\n']);
}
/** Surface mesh with one value per vertex and field, as VTK poly data. */
export function vtp(pos: Float32Array, idx: Uint32Array, arrays: { name: string; data: Float32Array }[]): Uint8Array {
  const n = idx.length / 3, off = Uint32Array.from({ length: n }, (_, i) => 3 * (i + 1)), blocks: ArrayBufferView[] = []; let at = 0; const tag = (a: ArrayBufferView, type: string, name: string, c = 1) => { const t = `<DataArray type="${type}" Name="${name}" NumberOfComponents="${c}" format="appended" offset="${at}"/>`; at += 8 + a.byteLength; blocks.push(a); return t; };
  const body = `<PointData>${arrays.map((a) => tag(a.data, 'Float32', a.name)).join('')}</PointData><Points>${tag(pos, 'Float32', 'Points', 3)}</Points><Polys>${tag(idx, 'UInt32', 'connectivity')}${tag(off, 'UInt32', 'offsets')}</Polys>`;
  return join([`<?xml version="1.0"?>\n<VTKFile type="PolyData" version="1.0" byte_order="LittleEndian" header_type="UInt64">\n<PolyData><Piece NumberOfPoints="${pos.length / 3}" NumberOfPolys="${n}">${body}</Piece></PolyData>\n<AppendedData encoding="raw">_`, ...blocks.flatMap((b) => [raw(BigUint64Array.of(BigInt(b.byteLength))), raw(b)]), '</AppendedData>\n</VTKFile>\n']);
}
/** GLB with vertex colours. Positions are z up in; glTF is y up. */
export function glb(pos: Float32Array, idx: Uint32Array, colours: Uint8Array, extras: unknown): Uint8Array {
  const p = new Float32Array(pos.length), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < pos.length; i += 3) { const q = [pos[i]!, pos[i + 2]!, -pos[i + 1]!]; for (let a = 0; a < 3; a++) { p[i + a] = q[a]!; min[a] = Math.min(min[a]!, p[i + a]!); max[a] = Math.max(max[a]!, p[i + a]!); } }
  const bin = join([raw(p), raw(idx), colours]), json = { asset: { version: '2.0', generator: 'AeroLab', extras }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], materials: [{ pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.9 }, doubleSided: true }], meshes: [{ primitives: [{ attributes: { POSITION: 0, COLOR_0: 2 }, indices: 1, material: 0 }] }], buffers: [{ byteLength: bin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: p.byteLength, target: 34962 }, { buffer: 0, byteOffset: p.byteLength, byteLength: idx.byteLength, target: 34963 }, { buffer: 0, byteOffset: p.byteLength + idx.byteLength, byteLength: colours.length, target: 34962 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: p.length / 3, type: 'VEC3', min, max }, { bufferView: 1, componentType: 5125, count: idx.length, type: 'SCALAR' }, { bufferView: 2, componentType: 5121, normalized: true, count: colours.length / 4, type: 'VEC4' }] };
  const pad = (b: Uint8Array, c: number): Uint8Array => { const o = new Uint8Array(Math.ceil(b.length / 4) * 4).fill(c); o.set(b); return o; }, j = pad(utf(JSON.stringify(json)), 32), b = pad(bin, 0), h = new DataView(new ArrayBuffer(20)), k = new DataView(new ArrayBuffer(8));
  h.setUint32(0, 0x46546c67, true); h.setUint32(4, 2, true); h.setUint32(8, 28 + j.length + b.length, true); h.setUint32(12, j.length, true); h.setUint32(16, 0x4e4f534a, true); k.setUint32(0, b.length, true); k.setUint32(4, 0x004e4942, true); return join([raw(h), j, raw(k), b]);
}
export const json = (v: unknown): Uint8Array => utf(JSON.stringify(v, null, 1));
export const html = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
