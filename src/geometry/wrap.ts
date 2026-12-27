// Clean closed surfaces for Precision mode: the original where it is watertight, otherwise a smooth skin around the voxel model.
import { mix, slots } from './display';

export interface Mesh { positions: Float32Array; index: Uint32Array }
/** One clean surface per part, with equal corners of the whole model joined and empty triangles dropped. Faces point outwards.
 *  Null when any part has an edge that is open, shared by more than two faces, or run the same way twice. */
export function closedParts(positions: Float32Array, index: Uint32Array, triPart: ArrayLike<number>, parts: number, size: number): Mesh[] | null {
  // Fixed tables, because Map and text keys are slow and overflow on large models.
  const e = size * 1e-6, n = positions.length / 3, room = slots(n), ids = new Int32Array(room), id = new Uint32Array(n), at = new Int32Array(3 * n), pos = new Float32Array(3 * n); let count = 0;
  for (let i = 0; i < n; i++) {
    const x = Math.round(positions[3 * i]! / e), y = Math.round(positions[3 * i + 1]! / e), z = Math.round(positions[3 * i + 2]! / e); let q = mix(x, y, z) & (room - 1);
    for (; ids[q]; q = (q + 1) & (room - 1)) { const o = 3 * (ids[q]! - 1); if (at[o] === x && at[o + 1] === y && at[o + 2] === z) break; }
    if (!ids[q]) { at[3 * count] = x; at[3 * count + 1] = y; at[3 * count + 2] = z; for (let a = 0; a < 3; a++) pos[3 * count + a] = positions[3 * i + a]!; ids[q] = ++count; } id[i] = ids[q]! - 1;
  }
  const first = new Uint32Array(parts + 1), tris = index.length / 3; for (let t = 0; t < tris; t++) first[triPart[t]! + 1]!++; for (let p = 0; p < parts; p++) first[p + 1]! += first[p]!;
  const order = new Uint32Array(tris), next = first.slice(); for (let t = 0; t < tris; t++) order[next[triPart[t]!]!++] = t;
  const out: Mesh[] = [], local = new Int32Array(count); // place of a corner in its own part, plus one
  for (let p = 0; p < parts; p++) {
    const from = first[p]!, most = first[p + 1]! - from, idx = new Uint32Array(3 * most), size2 = slots(3 * most), seen = new Int32Array(size2), ends = new Uint32Array(6 * most), used: number[] = []; let k = 0, m = 0, vol = 0;
    const find = (a: number, b: number): number => { let q = mix(a, b, 0) & (size2 - 1); for (; seen[q]; q = (q + 1) & (size2 - 1)) { const o = 2 * (seen[q]! - 1); if (ends[o] === a && ends[o + 1] === b) break; } return q; };
    for (let i = 0; i < most; i++) {
      const t = 3 * order[from + i]!, a = id[index[t]!]!, b = id[index[t + 1]!]!, c = id[index[t + 2]!]!; if (a === b || b === c || a === c) continue;
      for (let s = 0; s < 3; s++) { const u = s === 0 ? a : s === 1 ? b : c, v = s === 0 ? b : s === 1 ? c : a, q = find(u, v); if (seen[q]) return null; ends[2 * m] = u; ends[2 * m + 1] = v; seen[q] = ++m; if (!local[u]) { used.push(u); local[u] = used.length; } idx[k++] = local[u]! - 1; }
      const P = (v: number, x: number): number => pos[3 * v + x]!; vol += P(a, 0) * (P(b, 1) * P(c, 2) - P(b, 2) * P(c, 1)) - P(a, 1) * (P(b, 0) * P(c, 2) - P(b, 2) * P(c, 0)) + P(a, 2) * (P(b, 0) * P(c, 1) - P(b, 1) * P(c, 0));
    }
    if (k < 12 || !(Math.abs(vol) > size ** 3 * 1e-12)) return null; for (let i = 0; i < m; i++) if (!seen[find(ends[2 * i + 1]!, ends[2 * i]!)]) return null;
    if (vol < 0) for (let i = 0; i < k; i += 3) { const s = idx[i + 1]!; idx[i + 1] = idx[i + 2]!; idx[i + 2] = s; }
    const own = new Float32Array(3 * used.length); used.forEach((v, i) => { for (let a = 0; a < 3; a++) own[3 * i + a] = pos[3 * v + a]!; local[v] = 0; }); out.push({ positions: own, index: idx.slice(0, k) });
  }
  return out;
}
export const closed = (m: Mesh, size: number): Mesh | null => closedParts(m.positions, m.index, new Uint8Array(m.index.length / 3), 1, size)?.[0] ?? null;
/** A closed skin around solid cells (surface nets), smoothed but never moved more than half a cell. In metres on the object. */
export function wrap(flags: Uint8Array, dims: readonly number[], cell: number, shift: readonly number[]): Mesh {
  const [X, Y, Z] = dims as [number, number, number], full = flags.map((v) => (v === 1 ? 1 : 0)), step = [1, X, X * Y];
  // Two cells that meet only along an edge would pinch the skin into a line, so one of the empty corners between them is filled.
  for (let again = true; again;) { again = false; for (const [a, b] of [[0, 1], [0, 2], [1, 2]] as const) { const p = step[a]!, q = step[b]!, top = [X, Y, Z]; top[a]!--; top[b]!--; for (let z = 0; z < top[2]!; z++) for (let y = 0; y < top[1]!; y++) for (let x = 0; x < top[0]!; x++) { const i = (z * Y + y) * X + x, s = full[i]!, t = full[i + p]!; if (s === full[i + p + q] && t === full[i + q] && s !== t) { full[s ? i + p : i] = 1; again = true; } } } }
  const solid = (x: number, y: number, z: number): boolean => x >= 0 && y >= 0 && z >= 0 && x < X && y < Y && z < Z && full[(z * Y + y) * X + x] === 1, pos: number[] = [], idx: number[] = [], ids = new Map<string, number>();
  // Cells that touch only at a corner get their own corner points, so the skin never pinches.
  const corner = (x: number, y: number, z: number, cx: number, cy: number, cz: number): number => {
    const key = (a: number, b: number, c: number) => a + 2 * b + 4 * c, sx = cx - x + 1, sy = cy - y + 1, sz = cz - z + 1, seen = new Set([key(sx, sy, sz)]), todo = [[sx, sy, sz]]; while (todo.length) { const [a, b, c] = todo.pop() as [number, number, number]; for (const [p, q, r] of [[1 - a, b, c], [a, 1 - b, c], [a, b, 1 - c]] as const) { const k = key(p, q, r); if (!seen.has(k) && solid(x - 1 + p, y - 1 + q, z - 1 + r)) { seen.add(k); todo.push([p, q, r]); } } }
    const k = `${x},${y},${z},${Math.min(...seen)}`; let i = ids.get(k); if (i === undefined) { i = pos.length / 3; pos.push(x, y, z); ids.set(k, i); } return i; };
  const F: [number[], number[][]][] = [[[1, 0, 0], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]], [[-1, 0, 0], [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]]], [[0, 1, 0], [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]]], [[0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]], [[0, 0, 1], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]], [[0, 0, -1], [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]]]];
  for (let z = 0; z < Z; z++) for (let y = 0; y < Y; y++) for (let x = 0; x < X; x++) if (solid(x, y, z)) for (const [d, q] of F) if (!solid(x + d[0]!, y + d[1]!, z + d[2]!)) { const [a, b, c, e] = q.map((o) => corner(x + o[0]!, y + o[1]!, z + o[2]!, x, y, z)) as [number, number, number, number]; idx.push(a, b, c, a, c, e); }
  const n = pos.length / 3, home = Float32Array.from(pos), sum = new Float32Array(3 * n), count = new Uint16Array(n); let p = Float32Array.from(pos);
  for (let it = 0; it < 12; it++) { sum.fill(0); count.fill(0); for (let t = 0; t < idx.length; t += 6) { const [a, b, c, e] = [idx[t]!, idx[t + 1]!, idx[t + 2]!, idx[t + 5]!]; for (const [i, j] of [[a, b], [b, c], [c, e], [e, a]] as const) { for (let k = 0; k < 3; k++) { sum[3 * i + k]! += p[3 * j + k]!; sum[3 * j + k]! += p[3 * i + k]!; } count[i]!++; count[j]!++; } } p = p.map((v, i) => { const h = home[i]!, w = 0.4 * v + 0.6 * (sum[i]! / Math.max(1, count[(i / 3) | 0]!)); return Math.max(h - 0.5, Math.min(h + 0.5, w)); }); }
  return { positions: p.map((v, i) => (v - shift[i % 3]!) * cell), index: Uint32Array.from(idx) };
}
