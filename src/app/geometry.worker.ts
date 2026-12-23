import { simplify } from '../geometry/display';
import { arrange, type Arranged, type Placed, type Placement, voxelizeArranged } from '../geometry/place';
import { splitPieces } from '../import/pieces';
import type { ImportedModel } from '../import/types';
import { understand, type Understanding } from '../import/understand';

export type Ask =
  | { kind: 'load'; model: ImportedModel; name: string; split?: boolean }
  | { kind: 'arrange'; placement: Placement }
  | { kind: 'voxelize'; placement: Placement; N: number; U: number };
export interface Shape { positions: Float32Array; index: Uint32Array; size: Arranged['size']; frontal: number; warnings: string[]; triangles: number }
export interface Loaded { understanding: Understanding; names: string[] }
export type Answer = Loaded | Shape | Placed;

let model: ImportedModel | null = null, arranged: Arranged | null = null;
const SHOW = 1_000_000;
self.onmessage = (e: MessageEvent<{ id: number; ask: Ask }>) => {
  const { id, ask } = e.data;
  try {
    let out: Answer; const move: ArrayBuffer[] = [];
    if (ask.kind === 'load') {
      model = ask.split ? splitPieces(ask.model) : ask.model;
      out = { understanding: understand(model, ask.name), names: model.parts.map((p) => p.name) };
    } else if (ask.kind === 'arrange') {
      arranged = arrange(model!, ask.placement);
      const n = arranged.index.length / 3, d = n > SHOW ? simplify(arranged.positions, arranged.index, arranged.triPart) : { positions: arranged.positions.slice(), index: arranged.index.slice() };
      out = { positions: d.positions, index: d.index, size: arranged.size, frontal: arranged.frontal, warnings: arranged.warnings, triangles: n };
      move.push(d.positions.buffer as ArrayBuffer, d.index.buffer as ArrayBuffer);
    } else {
      out = voxelizeArranged(arranged!, ask.placement, ask.N, ask.U);
      move.push(out.model.flags.buffer as ArrayBuffer, out.model.boundary.buffer, out.sealed.buffer as ArrayBuffer);
    }
    self.postMessage({ id, out }, { transfer: move });
  } catch (x) { self.postMessage({ id, error: x instanceof Error ? x.message : String(x) }); }
};
