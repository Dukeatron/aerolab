// Turns a run into files and back. Volume statistics are kept as 16-bit floats, everything else at full precision.
import type { RunData, RunMeta } from '../analysis/run';
import type { Region, VolumeStats } from './recorder';

const bytes = (a: ArrayBufferView): Uint8Array => new Uint8Array(a.buffer as ArrayBuffer, a.byteOffset, a.byteLength);
/** A small container: JSON header with names, types and shapes, then the arrays, each on an 8-byte boundary. */
type Arr = Float32Array | Float64Array | Uint32Array | Uint16Array | Uint8Array | Float16Array;
const TYPES = { Float32Array, Float64Array, Uint32Array, Uint16Array, Uint8Array, Float16Array } as const;
export function pack(arrays: Record<string, Arr>, extra: unknown = null): Uint8Array {
  let at = 0; const list = Object.entries(arrays).map(([name, a]) => { const e = { name, type: a.constructor.name, length: a.length, at }; at += Math.ceil(a.byteLength / 8) * 8; return e; });
  const head = new TextEncoder().encode(JSON.stringify({ list, extra })), start = Math.ceil((8 + head.length) / 8) * 8, out = new Uint8Array(start + at), v = new DataView(out.buffer); v.setUint32(0, 0x314c4541, true); v.setUint32(4, head.length, true); out.set(head, 8); // "AEL1"
  Object.values(arrays).forEach((a, i) => out.set(bytes(a), start + list[i]!.at)); return out;
}
export function unpack(file: Uint8Array): { arrays: Record<string, Arr>; extra: unknown } {
  const b = file.slice().buffer, v = new DataView(b); if (v.getUint32(0, true) !== 0x314c4541) throw new Error('This run file is damaged'); const n = v.getUint32(4, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 8, n))) as { list: { name: string; type: keyof typeof TYPES; length: number; at: number }[]; extra: unknown }, start = Math.ceil((8 + n) / 8) * 8;
  return { extra: h.extra, arrays: Object.fromEntries(h.list.map((e) => [e.name, new TYPES[e.type](b, start + e.at, e.length)])) };
}
const packVolume = (s: VolumeStats): Uint8Array => pack({ data: Float16Array.from(s.data) }, { region: s.region, samples: s.samples });
const unpackVolume = (f: Uint8Array): VolumeStats => { const { arrays, extra } = unpack(f), e = extra as { region: Region; samples: number }; return { ...e, data: Float32Array.from(arrays.data!) }; };

export interface Files { write(name: string, data: Uint8Array): Promise<void>; read(name: string): Promise<Uint8Array | null> }
export const metaFile = (m: RunMeta): Uint8Array => new TextEncoder().encode(JSON.stringify(m));
export function historyFile(r: Pick<RunData, 'history'>): Uint8Array { return pack({ steps: r.history.steps, total: r.history.total, parts: r.history.parts }, { partCount: r.history.partCount }); }
export async function saveRun(f: Files, r: RunData): Promise<void> {
  await f.write('history.bin', historyFile(r)); await f.write('surface.bin', pack({ cells: r.surface.cells, part: r.surface.part, normal: r.surface.normal, data: r.surface.data }, { samples: r.surface.samples }));
  await f.write('half.bin', packVolume(r.half)); if (r.near) await f.write('near.bin', packVolume(r.near));
  await f.write('taps.bin', pack({ steps: r.taps.steps, data: r.taps.data }, { count: r.taps.count, width: r.taps.width })); await f.write('probes.bin', pack({ steps: r.probes.steps, data: r.probes.data }, { count: r.probes.count, width: r.probes.width }));
  await f.write('solid.bin', pack({ solid: r.solid })); await f.write('road.bin', pack({ road: r.road })); await f.write('meta.json', metaFile(r.meta)); // last, so a finished marker means finished files
}
export async function loadRun(f: Files): Promise<RunData> {
  const need = async (n: string): Promise<Uint8Array> => { const d = await f.read(n); if (!d) throw new Error('This run stopped before its data was saved. Only its settings and force history are left.'); return d; };
  const meta = JSON.parse(new TextDecoder().decode(await need('meta.json'))) as RunMeta, h = unpack(await need('history.bin')), s = unpack(await need('surface.bin')), near = await f.read('near.bin'), series = (u: ReturnType<typeof unpack>) => ({ ...(u.extra as { count: number; width: number }), steps: u.arrays.steps as Float64Array, data: u.arrays.data as Float32Array });
  return { meta, history: { steps: h.arrays.steps as Float64Array, total: h.arrays.total as Float32Array, parts: h.arrays.parts as Float32Array, partCount: (h.extra as { partCount: number }).partCount },
    surface: { samples: (s.extra as { samples: number }).samples, cells: s.arrays.cells as Uint32Array, part: s.arrays.part as Uint16Array, normal: s.arrays.normal as Float32Array, data: s.arrays.data as Float32Array },
    half: unpackVolume(await need('half.bin')), near: near ? unpackVolume(near) : null, taps: series(unpack(await need('taps.bin'))), probes: series(unpack(await need('probes.bin'))), road: unpack(await need('road.bin')).arrays.road as Float32Array, solid: unpack(await need('solid.bin')).arrays.solid as Uint8Array };
}
