/** Triangles drawn as they are. Only larger models get a lighter copy. */
export const SHOW = 4_000_000;
export interface Light { positions: Float32Array; index: Uint32Array; triPart: Uint16Array }
const THIN = 700, GRIDS = [2000, 1400, 980, THIN, 490, 340, 240, 170, 120, 80, 56, 40, 28, 20, 14, 10, 7, 5, 3, 2];
/** The next grid up, to try again after the model has turned. */
export const finer = (cells: number): number => GRIDS[Math.max(0, GRIDS.indexOf(cells) - 1)]!;

/** The finest copy with at most `most` triangles. Below 1/700 of the length thin tubes and sheets crumple, so from there on twice as many are allowed.
 *  `start` is the grid to try first, such as the one that fitted this model before. */
export function lighter(positions: Float32Array, index: Uint32Array, triPart: Uint16Array, most = SHOW, start = GRIDS[0]!): Light & { cells: number } {
  for (const cells of GRIDS) if (cells <= start) { const s = simplify(positions, index, triPart, cells, cells > THIN ? most : 2 * most); if (s) return { ...s, cells }; }
  throw new Error('No lighter copy fits');
}
/** Slots for an open-addressing hash table that stays at most half full. */
export const slots = (n: number): number => 2 ** Math.ceil(Math.log2(2 * n + 2));
export const mix = (a: number, b: number, c: number): number => { let h = Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca6b) ^ Math.imul(c, 0xc2b2ae35); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); return (h ^ (h >>> 13)) >>> 0; };

/** Merges vertices on a grid and drops triangles that collapse or repeat. The full model is simulated.
 *  Null as soon as more than `most` vertices or triangles would remain. Fixed tables, because Map and plain arrays overflow on very large scans. */
export function simplify(positions: Float32Array, index: Uint32Array, triPart: Uint16Array, cells: number, most: number): Light | null {
  let hi = 0; for (let i = 0; i < positions.length; i++) if (positions[i]! > hi) hi = positions[i]!;
  const s = cells / (hi || 1), n = positions.length / 3, room = Math.min(n, most), size = slots(room), keys = new Float64Array(size), ids = new Int32Array(size), map = new Uint32Array(n), pos = new Float32Array(3 * room); let count = 0;
  for (let i = 0; i < n; i++) {
    const x = Math.round(positions[3 * i]! * s), y = Math.round(positions[3 * i + 1]! * s), z = Math.round(positions[3 * i + 2]! * s), key = (x * 2048 + y) * 2048 + z;
    let q = mix(x, y, z) & (size - 1); while (ids[q] && keys[q] !== key) q = (q + 1) & (size - 1);
    if (!ids[q]) { if (count === room) return null; pos.set(positions.subarray(3 * i, 3 * i + 3), 3 * count); keys[q] = key; ids[q] = ++count; }
    map[i] = ids[q]! - 1;
  }
  const keep = Math.min(triPart.length, most), seats = slots(keep), seen = new Int32Array(seats), idx = new Uint32Array(3 * keep), part = new Uint16Array(keep); let kept = 0;
  for (let t = 0; t < triPart.length; t++) {
    let a = map[index[3 * t]!]!, b = map[index[3 * t + 1]!]!, c = map[index[3 * t + 2]!]!; if (a === b || b === c || a === c) continue;
    // Smallest corner first, keeping the way round. The mirrored triangle counts as the same: both sides are drawn alike.
    if (b < a && b < c) [a, b, c] = [b, c, a]; else if (c < a) [a, b, c] = [c, a, b];
    let q = mix(a, Math.min(b, c), Math.max(b, c)) & (seats - 1), same = false;
    for (; seen[q]; q = (q + 1) & (seats - 1)) { const o = 3 * (seen[q]! - 1), v = idx[o + 1]!, w = idx[o + 2]!; if (idx[o] === a && ((v === b && w === c) || (v === c && w === b))) { same = true; break; } }
    if (same) continue; if (kept === keep) return null;
    idx[3 * kept] = a; idx[3 * kept + 1] = b; idx[3 * kept + 2] = c; part[kept] = triPart[t]!; seen[q] = ++kept;
  }
  return { positions: pos.slice(0, 3 * count), index: idx.slice(0, 3 * kept), triPart: part.slice(0, kept) };
}
/** The same surface with identical corners stored once. STL files repeat every corner about six times. */
export function weld(positions: Float32Array, index: Uint32Array): { positions: Float32Array; index: Uint32Array } {
  const n = positions.length / 3; if (n <= index.length / 3) return { positions: positions.slice(), index: index.slice() };
  const bits = new Int32Array(positions.buffer, positions.byteOffset, positions.length), size = slots(n), ids = new Int32Array(size), map = new Uint32Array(n), pos = new Float32Array(positions.length); let count = 0;
  for (let i = 0; i < n; i++) {
    const x = positions[3 * i]!, y = positions[3 * i + 1]!, z = positions[3 * i + 2]!; let q = mix(bits[3 * i]!, bits[3 * i + 1]!, bits[3 * i + 2]!) & (size - 1);
    for (; ids[q]; q = (q + 1) & (size - 1)) { const o = 3 * (ids[q]! - 1); if (pos[o] === x && pos[o + 1] === y && pos[o + 2] === z) break; }
    if (!ids[q]) { pos[3 * count] = x; pos[3 * count + 1] = y; pos[3 * count + 2] = z; ids[q] = ++count; }
    map[i] = ids[q]! - 1;
  }
  return { positions: pos.slice(0, 3 * count), index: index.map((v) => map[v]!) };
}
