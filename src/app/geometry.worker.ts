import { BSTRIDE, EMPTY } from '../solver/types';
import { closed, type Mesh, wrap } from '../geometry/wrap';
import { unzipSync } from 'fflate';
import { finer, lighter, SHOW, weld } from '../geometry/display';
import { arrange, type Arranged, type Placed, type Placement, solidArranged, voxelizeArranged } from '../geometry/place';
import { splitPieces } from '../import/pieces';
import type { ImportedModel } from '../import/types';
import { weight } from '../import/unpack';
import { understand, type Understanding } from '../import/understand';

export type Ask =
  | { kind: 'load'; model: ImportedModel; name: string; split?: boolean }
  | { kind: 'arrange'; placement: Placement }
  | { kind: 'shape'; model: ImportedModel; placement: Placement; name: string }
  | { kind: 'precise'; placement: Placement; N: number; U: number; V: number }
  | { kind: 'unzip'; file: Uint8Array }
  | { kind: 'voxelize'; placement: Placement; N: number; U: number; V: number };
export interface Shape { positions: Float32Array; index: Uint32Array; size: Arranged['size']; frontal: number; warnings: string[]; triangles: number }
export interface Loaded { understanding: Understanding; names: string[] }
export interface Unzipped { files: Record<string, Uint8Array> }
/** Closed surfaces for Precision mode, and the voxel grid its results are read back on. */
export interface Precise { placed: Placed & { /** Air cells next to the object, and their parts. */ touching: Uint32Array; touchingPart: Uint16Array }; parts: Mesh[]; /** False when a smooth skin replaces a surface with holes. */ exact: boolean }
export type Answer = Loaded | Shape | Placed | Unzipped | Precise;

let model: ImportedModel | null = null, arranged: Arranged | null = null;
/** The grid that gave the last lighter copy of this model, so placing it again does not search from the start. */
let fitted = { triangles: 0, cells: 0, pose: '' };
self.onmessage = (e: MessageEvent<{ id: number; ask: Ask }>) => {
  const { id, ask } = e.data;
  try {
    let out: Answer; const move: ArrayBuffer[] = [];
    if (ask.kind === 'load') {
      fitted = { triangles: 0, cells: 0, pose: '' }; model = ask.split ? splitPieces(ask.model) : ask.model;
      out = { understanding: understand(model, ask.name), names: model.parts.map((p) => p.name) };
    } else if (ask.kind === 'unzip') { // a project file may come from anyone: fixed names only, and a limit on what it may grow to
      let total = 0; const files = unzipSync(ask.file, { filter: (f) => { if (!/^(meta|history|surface|half|near|road|taps|probes|solid|findings|show|thumb|model|snap-\d{4})\.(json|bin|png)$/.test(f.name)) return false; total += weight(f); if (total > 12e9) throw new Error('This project file is too large to open'); return true; } });
      out = { files }; for (const f of Object.values(files)) if (f.byteLength === f.buffer.byteLength) move.push(f.buffer as ArrayBuffer);
    } else if (ask.kind === 'precise') {
      const a = arrange(model!, ask.placement), S = Math.max(...a.size), n = Math.max(...a.triPart) + 1, tri: number[][] = Array.from({ length: n }, () => []); a.triPart.forEach((p, t) => { tri[p]!.push(a.index[3 * t]!, a.index[3 * t + 1]!, a.index[3 * t + 2]!); });
      const parts = n <= 64 ? tri.map((t) => closed({ positions: a.positions, index: Uint32Array.from(t) }, S)) : [null], exact = parts.every((p) => !!p), placed = voxelizeArranged(a, ask.placement, ask.N, ask.U, ask.V);
      let use = parts as Mesh[]; if (!exact) { const f = solidArranged(a, ask.placement, 192); use = [wrap(f.flags, f.dims, f.cell, f.shift)]; } const touching: number[] = [], touchingPart: number[] = [], b = placed.model.boundary; for (let o = 0; o < b.length; o += BSTRIDE) if (b[o] !== EMPTY) { touching.push(b[o]!); touchingPart.push(b[o + 2]!); } out = { parts: use, exact, placed: { ...placed, touching: Uint32Array.from(touching), touchingPart: Uint16Array.from(touchingPart) } };
    } else if (ask.kind === 'arrange' || ask.kind === 'shape') {
      const a = arrange(ask.kind === 'shape' ? (ask.placement.split ? splitPieces(ask.model) : ask.model) : model!, ask.placement), arranged_ = a; if (ask.kind === 'arrange') arranged = a;
      const n = arranged_.index.length / 3, pose = JSON.stringify(ask.placement, (_k, v: unknown) => (v instanceof Set ? [...v] : v)), known = ask.kind === 'arrange' && fitted.triangles === n;
      let d: Pick<Shape, 'positions' | 'index'>; if (n > SHOW) { const l = lighter(arranged_.positions, arranged_.index, arranged_.triPart, SHOW, known ? (fitted.pose === pose ? fitted.cells : finer(fitted.cells)) : undefined); if (ask.kind === 'arrange') fitted = { triangles: n, cells: l.cells, pose }; d = l; } else d = weld(arranged_.positions, arranged_.index);
      out = { positions: d.positions, index: d.index, size: arranged_.size, frontal: arranged_.frontal, warnings: arranged_.warnings, triangles: n };
      move.push(d.positions.buffer as ArrayBuffer, d.index.buffer as ArrayBuffer);
    } else {
      out = voxelizeArranged(arranged!, ask.placement, ask.N, ask.U, ask.V);
      move.push(out.model.flags.buffer as ArrayBuffer, out.model.boundary.buffer, out.sealed.buffer as ArrayBuffer);
    }
    self.postMessage({ id, out }, { transfer: move });
  } catch (x) { self.postMessage({ id, error: x instanceof Error ? x.message : String(x) }); }
};
