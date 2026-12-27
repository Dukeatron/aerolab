// The quick versions of slow steps must give exactly what the plain versions give.
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RunStore } from '../../electron/runs';
import { stl } from '../../precision/case';
import { Context } from '../../src/analysis/catalogue';
import type { RunData } from '../../src/analysis/run';
import { fft } from '../../src/analysis/signal';
import { onMesh } from '../../src/export/folder';
import { closed, closedParts, type Mesh } from '../../src/geometry/wrap';
import type { ImportedModel, Part } from '../../src/import/types';
import { bounds, size, understand } from '../../src/import/understand';

const random = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const part = (name: string, positions: number[]): Part => ({ name, positions: Float32Array.from(positions), index: null });

describe('understanding a model with many parts', () => {
  /** The rule as written: a flat part much larger than all the others together is scenery. */
  const plain = (m: ImportedModel): number[] => m.parts.flatMap((p, i) => { const s = size(bounds([p])).sort((a, b) => a - b), o = size(bounds(m.parts.filter((_, j) => j !== i))); return s[0]! < 0.02 * s[2]! && s[1]! > 0.5 * s[2]! && Math.hypot(...s) > 1.3 * Math.hypot(...o) ? [i] : []; });
  it('finds the same scenery as comparing every part with all the others', () => {
    const r = random(11); let found = 0;
    for (let k = 0; k < 300; k++) {
      const parts = Array.from({ length: 2 + Math.floor(r() * 6) }, (_, i) => { const at = [0, 1, 2].map(() => r() * 2), d = r() < 0.4 ? [8 * r() + 1, 8 * r() + 1, 0.001] : [r(), r(), r()]; return part(`p${i}`, r() < 0.08 ? [] : Array.from({ length: 12 }, (_, j) => at[j % 3]! + (j < 3 ? 0 : j < 6 ? 1 : r()) * d[j % 3]!)); });
      const m: ImportedModel = { parts, unit: 1, up: 'z', format: 'x', via: 'three', notes: [] }, want = plain(m); found += want.length; expect(understand(m).hidden.map((h) => h.part)).toEqual(want.length === parts.length ? [] : want);
    }
    expect(found).toBeGreaterThan(20);
  });
  it('takes time in step with the size, not the number of parts squared', () => {
    const one = Array.from({ length: 3000 }, (_, i) => i % 7), m: ImportedModel = { parts: Array.from({ length: 2000 }, (_, i) => part(`p${i}`, one)), unit: 1, up: 'z', format: 'x', via: 'three', notes: [] };
    const t = performance.now(); understand(m); expect(performance.now() - t).toBeLessThan(2000); // 12 thousand million reads the old way
  });
});

/** A box as loose triangles, wound outwards, with its lowest corner at `a`. */
const box = (a: number[], d: number[]): number[] => [0, 3, 1, 0, 2, 3, 4, 7, 6, 4, 5, 7, 0, 5, 4, 0, 1, 5, 2, 7, 3, 2, 6, 7, 0, 6, 2, 0, 4, 6, 1, 7, 5, 1, 3, 7].flatMap((c) => [a[0]! + (c & 1) * d[0]!, a[1]! + ((c >> 1) & 1) * d[1]!, a[2]! + (c >> 2) * d[2]!]);
const corners = (m: Mesh): number[] => Array.from(m.index, (i) => [0, 1, 2].map((a) => m.positions[3 * i + a]!)).flat();

it('checks all parts for holes at once, with the answer each part gets alone', () => {
  const soup = [box([0, 0, 0], [1, 1, 1]), box([1, 0, 0], [1, 2, 1]), box([3, 0, 0], [0.5, 0.5, 0.5])], pos = Float32Array.from(soup.flat()), index = Uint32Array.from({ length: 108 }, (_, i) => i), owner = Uint16Array.from({ length: 36 }, (_, t) => Math.floor(t / 12));
  const all = closedParts(pos, index, owner, 3, 3.5)!; expect(all).toHaveLength(3); all.forEach((m, p) => { expect(m.positions).toHaveLength(24); expect(corners(m)).toEqual(corners(closed({ positions: Float32Array.from(soup[p]!), index: index.slice(0, 36) }, 3.5)!)); });
  expect(corners(all[0]!)).toEqual(soup[0]); // nothing moved or turned
  expect(closedParts(pos, index.slice(0, 105), owner.slice(0, 35), 3, 3.5)).toBeNull(); expect(closedParts(pos, index, owner, 4, 3.5)).toBeNull(); // a hole; an empty part
});
it('checks a surface of over a million triangles', () => { // spreading that many values into one call used to overflow the stack
  const n = 100_000, pos = new Float32Array(n * 108), one = box([0, 0, 0], [0.5, 0.5, 0.5]); for (let b = 0; b < n; b++) for (let i = 0; i < 108; i++) pos[108 * b + i] = one[i]! + (i % 3 === 0 ? b % 50 : i % 3 === 1 ? Math.floor(b / 50) % 50 : Math.floor(b / 2500));
  const m = closed({ positions: pos, index: Uint32Array.from({ length: 36 * n }, (_, i) => i) }, 50)!; expect(m.positions.length / 3).toBe(8 * n); expect(m.index.length / 36).toBe(n);
});

it('spreads surface values onto a mesh exactly as looking up every neighbour does', () => {
  const r = random(5), dims = [40, 30, 20], ids = [...new Set(Array.from({ length: 500 }, () => (6 + Math.floor(r() * 9)) * 1200 + (8 + Math.floor(r() * 12)) * 40 + 10 + Math.floor(r() * 20)))], cells = Uint32Array.from(ids), fields = [0, 1].map(() => Float32Array.from(ids, () => r() * 2 - 1));
  const mesh = Float32Array.from({ length: 3000 }, (_, i) => (r() * [44, 34, 24][i % 3]! - 2 - 1.5) * 0.1), x = new Context({ meta: { dims, cell: 0.1, shift: [1.5, 1.5, 1.5], kmh: 100, U: 0.05, area: 1, size: [1, 1, 1], conditions: {}, user: {} }, surface: { cells } } as unknown as RunData);
  const at = new Map(ids.map((k, c) => [k, c])), plain = (f: Float32Array): Float32Array => { const out = new Float32Array(1000); let last = 0; for (let i = 0; i < 1000; i++) { const p = [0, 1, 2].map((a) => mesh[3 * i + a]! / 0.1 + 1.5 - 0.5), b = p.map(Math.round); let s = 0, w = 0; for (let R = 1; R < 5 && !w; R++) for (let dz = -R; dz <= R; dz++) for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const q = [b[0]! + dx, b[1]! + dy, b[2]! + dz]; if (q.some((v, a) => v < 0 || v >= dims[a]!)) continue; const c = at.get((q[2]! * 30 + q[1]!) * 40 + q[0]!); if (c === undefined) continue; const g = Math.exp(-((q[0]! - p[0]!) ** 2 + (q[1]! - p[1]!) ** 2 + (q[2]! - p[2]!) ** 2)); s += g * f[c]!; w += g; } last = out[i] = w ? s / w : last; } return out; };
  onMesh(x, fields, mesh).forEach((v, k) => { expect(v).toEqual(plain(fields[k]!)); });
});

it('transforms signals with stored tables to the last digit', () => {
  const r = random(3), n = 256, re = Float64Array.from({ length: n }, r), im = Float64Array.from({ length: n }, r), a = re.slice(), b = im.slice();
  for (let i = 1, j = 0; i < n; i++) { let k = n >> 1; for (; j & k; k >>= 1) j ^= k; j ^= k; if (i < j) { [a[i], a[j]] = [a[j]!, a[i]!]; [b[i], b[j]] = [b[j]!, b[i]!]; } }
  for (let len = 2; len <= n; len <<= 1) { const w = (-2 * Math.PI) / len; for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) { const c = Math.cos(w * k), s = Math.sin(w * k), p = i + k, q = p + len / 2, x = a[q]! * c - b[q]! * s, y = a[q]! * s + b[q]! * c; a[q] = a[p]! - x; b[q] = b[p]! - y; a[p]! += x; b[p]! += y; } }
  fft(re, im); expect(re).toEqual(a); expect(im).toEqual(b);
});

it('copies only the flow pictures of a run into an exported folder', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'aerolab-copy-')), id = '20260101000000-abcde', to = join(dir, 'out'); mkdirSync(join(dir, id)); mkdirSync(to); for (const f of ['snap-0001.bin', 'snap-0002.bin', 'meta.json', 'snap-1.bin']) writeFileSync(join(dir, id, f), f);
  const s = new RunStore(dir); expect(await s.copySnapshots(id, to)).toBe(2); expect(readdirSync(to).sort()).toEqual(['snap-0001.bin', 'snap-0002.bin']); expect(readFileSync(join(to, 'snap-0002.bin'), 'utf8')).toBe('snap-0002.bin'); await expect(s.copySnapshots('../x', to)).rejects.toThrow();
  expect(await s.copySnapshots('20260101000000-zzzzz', to)).toBe(0); // deleted while still on screen
});

it('writes a surface in pieces that make one whole STL file', () => {
  const n = 12_000, positions = Float32Array.from({ length: 9 * n }, (_, i) => Math.floor(i / 9) + [0, 0, 0, 1, 0, 0, 0, 1, 0][i % 9]!), pieces = [...stl({ positions, index: Uint32Array.from({ length: 3 * n }, (_, i) => i) }, 'p0')], lines = pieces.join('').split('\n');
  expect(pieces.length).toBeGreaterThan(2); expect(lines).toHaveLength(7 * n + 3); expect(lines[0]).toBe('solid p0'); expect(lines.at(-2)).toBe('endsolid p0'); expect(lines.filter((l) => l === 'endfacet')).toHaveLength(n); expect(lines).not.toContain(undefined); expect(lines.slice(1, -2).every((l) => l !== '')).toBe(true);
});
