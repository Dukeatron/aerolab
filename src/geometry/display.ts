/** A lighter copy for drawing: vertices are merged on a grid and collapsed triangles dropped. The full model is simulated. */
export function simplify(positions: Float32Array, index: Uint32Array, triPart: Uint16Array, cells = 400): { positions: Float32Array; index: Uint32Array; triPart: Uint16Array } {
  let hi = 0; for (const v of positions) if (v > hi) hi = v;
  const s = cells / (hi || 1), ids = new Map<number, number>(), map = new Uint32Array(positions.length / 3), pos: number[] = [], idx: number[] = [], part: number[] = [];
  for (let i = 0; i < map.length; i++) {
    const key = (Math.round(positions[3 * i]! * s) * 2048 + Math.round(positions[3 * i + 1]! * s)) * 2048 + Math.round(positions[3 * i + 2]! * s);
    let id = ids.get(key); if (id === undefined) { id = pos.length / 3; ids.set(key, id); pos.push(positions[3 * i]!, positions[3 * i + 1]!, positions[3 * i + 2]!); }
    map[i] = id;
  }
  for (let t = 0; t < triPart.length; t++) {
    const a = map[index[3 * t]!]!, b = map[index[3 * t + 1]!]!, c = map[index[3 * t + 2]!]!;
    if (a !== b && b !== c && a !== c) { idx.push(a, b, c); part.push(triPart[t]!); }
  }
  return { positions: Float32Array.from(pos), index: Uint32Array.from(idx), triPart: Uint16Array.from(part) };
}
