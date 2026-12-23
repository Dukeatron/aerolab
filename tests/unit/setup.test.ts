import { describe, expect, it } from 'vitest';
import { maximumN, runSteps, tunnel } from '../../src/geometry/tunnel';
import type { ImportedModel, Part } from '../../src/import/types';
import { understand } from '../../src/import/understand';

const box = (name: string, sx: number, sy: number, sz: number, x = 0): Part => {
  const p: number[] = []; for (const a of [0, 1]) for (const b of [0, 1]) for (const c of [0, 1]) p.push(x + a * sx, b * sy, c * sz);
  return { name, positions: Float32Array.from(p), index: Uint32Array.from([0, 1, 2]) };
};
const model = (parts: Part[], extra: Partial<ImportedModel> = {}): ImportedModel => ({ parts, unit: null, up: 'z', format: 'x', via: 'three', notes: [], ...extra });

describe('understanding a model', () => {
  it('sees a car in millimetres standing on a studio floor', () => {
    const u = understand(model([box('Body', 4500, 1800, 1200), box('Wheel_FL', 600, 200, 600), box('wheel_RR', 600, 200, 600, 3000), box('SteeringWheel', 300, 300, 30, 1500), box('Studio floor', 20000, 20000, 1)]));
    expect(u).toMatchObject({ type: 'vehicle', unit: 1e-3, unitKnown: false, wheels: [1, 2], forward: 'x', speed: 120 });
    expect(u.hidden.map((h) => h.part)).toEqual([4]);
  });
  it('turns a wing across the flow, stands a tower up, and falls back to a free object', () => {
    expect(understand(model([box('Main wing', 1, 10, 0.1)], { unit: 1 }))).toMatchObject({ type: 'flying', forward: 'x' });
    expect(understand(model([box('Mesh', 10, 10, 80)]))).toMatchObject({ type: 'standing', unit: 1 });
    expect(understand(model([box('Mesh', 2, 2, 2)]))).toMatchObject({ type: 'free', hidden: [], unit: 1 });
  });
  it('does not mistake "carpet" or "Cube" for a car, or hide the only part', () => {
    expect(understand(model([box('Carpet', 2, 2, 1)])).type).toBe('free');
    expect(understand(model([box('floor', 2, 2, 0)])).hidden).toEqual([]);
  });
});

describe('tunnel', () => {
  it('matches the size and memory table for a typical car', () => {
    for (const [N, millions] of [[64, 2.8], [96, 9.6], [160, 44], [224, 121]] as const) {
      const t = tunnel([4.5, 1.8, 1.25], 2, N, 'moving');
      console.log(`[measured] car N ${N}: ${(t.cells / 1e6).toFixed(1)} M cells (table ${millions}), blockage ${(t.blockage * 100).toFixed(1)}%`);
      expect(Math.abs(t.cells / 1e6 / millions - 1)).toBeLessThan(0.1);
    }
    expect(runSteps(96, 0.1)).toBe(120 * 96);
  });
  it('keeps blockage at 5% or less for blunt objects', () => {
    for (const g of ['moving', 'none'] as const) { const t = tunnel([1, 10, 10], 100, 64, g); expect(t.blockage).toBeLessThanOrEqual(0.05); }
  });
  it('never plans past 65% of memory', () => {
    const mem = 24 * 2 ** 30, make = (N: number) => tunnel([4.5, 1.8, 1.25], 2, N, 'moving'), N = maximumN(make, mem);
    expect(make(N).bytes).toBeLessThanOrEqual(0.65 * mem); expect(make(N + 1).bytes).toBeGreaterThan(0.65 * mem);
  });
});
