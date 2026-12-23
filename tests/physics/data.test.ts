import { expect, it } from 'vitest';
import { airField, CATALOGUE, Context, entriesFor, findings, numbers } from '../../src/analysis/catalogue';
import { FIELDS } from '../../src/analysis/fields';
import { byRegion, forceInBox, meanTotals, secondOpinion, sections } from '../../src/analysis/forces';
import type { RunData } from '../../src/analysis/run';
import { surfaceField, SURFACES } from '../../src/analysis/surface';
import { loadRun, saveRun } from '../../src/record/store';
import { sampleRun } from './case';

/** Things that must hold for every run, whatever the object. */
async function check(r: RunData): Promise<void> {
  const x = new Context(r), t = meanTotals(r), F = x.s.F, close = (a: number, b: number, scale: number, tol = 0.02) => expect(Math.abs(a - b)).toBeLessThan(tol * Math.abs(scale));
  // Every way of adding up the force gives the same total.
  for (const a of [0, 2]) { close(byRegion(r).reduce((s, q) => s + q.force[a]!, 0), t[a]!, t[0]!); close(x.parts.reduce((s, q) => s + q[a]!, 0), t[a]!, t[0]!, 1e-4); for (const ax of [0, 1, 2] as const) { const q = sections(r, ax, x.s); close(q.sum[q.sum.length - 1]![a]!, t[a]! * F, t[0]! * F); } close(forceInBox(r, [-9e9, -9e9, -9e9], [9e9, 9e9, 9e9])[a]!, t[a]! * F, t[0]! * F); }
  const why: string[] = [];
  for (const e of entriesFor(r.meta.type)) { const v = e.value(x); if (v.kind === 'none') { why.push(`${e.id}: ${v.why}`); continue; }
    if (v.kind === 'number') expect(Number.isFinite(v.value), e.id).toBe(true); if (v.kind === 'lines') { expect(v.lines.length, e.id).toBeGreaterThan(0); for (const l of v.lines) { expect(l.x.length, e.id).toBe(l.y.length); expect(l.x.length, e.id).toBeGreaterThan(0); expect(l.y.some(Number.isFinite), e.id).toBe(true); } }
    if (v.kind === 'table') { expect(v.rows.length, e.id).toBeGreaterThan(0); for (const w of v.rows) { expect(w.length, e.id).toBe(v.head.length); for (const c of w) if (typeof c === 'number') expect(Number.isFinite(c), `${e.id} ${w.join()}`).toBe(true); } } if (v.kind === 'map') expect(v.z.length, e.id).toBe(v.x.length); }
  for (const f of FIELDS) expect(airField(x, f.id).every(Number.isFinite), f.id).toBe(true); for (const f of SURFACES) expect(surfaceField(f.id, r).every(Number.isFinite), f.id).toBe(true);
  const files = new Map<string, Uint8Array>(), io = { write: async (n: string, d: Uint8Array) => { files.set(n, d); }, read: async (n: string) => files.get(n) ?? null }; await saveRun(io, r); const back = await loadRun(io);
  expect(meanTotals(back)).toEqual(t); expect(back.surface.data).toEqual(r.surface.data); expect(secondOpinion(back).wake).toBeCloseTo(secondOpinion(r).wake, 2);
  const g = secondOpinion(r); console.log(`[measured] ${r.meta.name}: Cd ${x.stat(0).mean.toFixed(3)}, in the wake ${g.wake.toFixed(3)} (gap ${(g.difference * 100).toFixed(1)}%), ${Object.keys(numbers(x)).length} numbers; not available: ${why.join('; ') || 'nothing'}\n  ${findings(x).map((f) => f.text).join('\n  ')}`); expect(g.difference).toBeLessThan(0.15);
}
it('every catalogue entry says what it is', () => { const ids = new Set<string>(); for (const e of CATALOGUE) { expect(ids.has(e.id), e.id).toBe(false); ids.add(e.id); for (const k of ['name', 'cls', 'formula', 'plain'] as const) expect(e[k], e.id).toBeTruthy(); expect(typeof e.unit).toBe('string'); } console.log(`[measured] catalogue: ${ids.size} entries`); });
it('car: data are complete and agree with each other', async () => check(await sampleRun('Car', 64, 8, { probe: true, user: { mass: 1400, power: 100_000 } })));
it('wing: data are complete and agree with each other', async () => check(await sampleRun('Wing', 48, 7, { change: { pitch: 5 }, probe: true, user: { mass: 500 } })));
it('tower: data are complete and agree with each other', async () => check(await sampleRun('Tower', 48, 8, { probe: true, user: { frequency: 0.2 } })));
it('ball as a free object: data are complete and agree with each other', async () => check(await sampleRun('Ball', 40, 7, { change: { type: 'free' }, probe: true, user: { mass: 0.4 } })));
