import type { ImportedModel, Part } from './types';

/** Splits every part into its disconnected pieces, joining corners that share a position. */
export function splitPieces(m: ImportedModel, most = 2000): ImportedModel {
  const parts: Part[] = [];
  for (const p of m.parts) {
    if (p.points) { parts.push(p); continue; }
    const n = p.positions.length / 3, at = new Map<string, number>(), root = new Uint32Array(n), idx = p.index ?? Uint32Array.from({ length: Math.floor(n / 3) * 3 }, (_, i) => i);
    const find = (i: number): number => { while (root[i] !== i) { root[i] = root[root[i]!]!; i = root[i]!; } return i; };
    for (let i = 0; i < n; i++) { const k = `${p.positions[3 * i]},${p.positions[3 * i + 1]},${p.positions[3 * i + 2]}`, f = at.get(k); if (f === undefined) at.set(k, i); root[i] = f ?? i; }
    for (let t = 0; t < idx.length; t += 3) { const a = find(idx[t]!); root[find(idx[t + 1]!)] = a; root[find(idx[t + 2]!)] = a; }
    const groups = new Map<number, number[]>();
    for (let t = 0; t < idx.length; t += 3) { const r = find(idx[t]!); let g = groups.get(r); if (!g) groups.set(r, g = []); g.push(idx[t]!, idx[t + 1]!, idx[t + 2]!); }
    if (groups.size < 2 || groups.size > most) { parts.push(p); continue; }
    [...groups.values()].sort((a, b) => b.length - a.length).forEach((g, i) => {
      const used = new Map<number, number>(), pos: number[] = [], out = new Uint32Array(g.length);
      g.forEach((v, k) => { let j = used.get(v); if (j === undefined) { j = used.size; used.set(v, j); pos.push(p.positions[3 * v]!, p.positions[3 * v + 1]!, p.positions[3 * v + 2]!); } out[k] = j; });
      parts.push({ name: `${p.name} ${i + 1}`, positions: Float32Array.from(pos), index: out });
    });
  }
  return { ...m, parts };
}
