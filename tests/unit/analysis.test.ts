import { describe, expect, it } from 'vitest';
import { cores, field, flowRate, middleEigen, sample } from '../../src/analysis/fields';
import { coastDown, terminalSpeed, topSpeed } from '../../src/analysis/forces';
import { coherence, correlation, dominant, noise, phaseAverage, pod, spectrogram, spectrum } from '../../src/analysis/signal';
import { aeroBalance, axleLift } from '../../src/analysis/vehicle';
import type { VolumeStats } from '../../src/record/recorder';

const wave = (n: number, dt: number, f: number, a = 1, p = 0) => Float64Array.from({ length: n }, (_, i) => a * Math.sin(2 * Math.PI * f * i * dt + p));
/** Statistics for a steady velocity field with a small known fluctuation. */
function volume(size: [number, number, number], u: (x: number, y: number, z: number) => [number, number, number, number], wob = 0): VolumeStats { const data = new Float32Array(size[0] * size[1] * size[2] * 12); let o = 0; for (let z = 0; z < size[2]; z++) for (let y = 0; y < size[1]; y++) for (let x = 0; x < size[0]; x++, o += 12) { const [a, b, c, p] = u(x + 0.5, y + 0.5, z + 0.5); data.set([a, b, c, p, a * a + wob, b * b + wob, c * c + wob, p * p + 0.04, a * b + wob / 2, a * c, b * c, p ** 3 + 3 * p * 0.04], o); } return { region: { min: [0, 0, 0], size, step: 1 }, samples: 10, data }; }

describe('signals', () => {
  it('finds a frequency, keeps the variance, and stays quiet on noise', () => {
    const v = wave(2048, 0.01, 7.3), s = spectrum(v, 0.01), d = dominant(s)!; expect(d.f).toBeCloseTo(7.3, 1); expect(s.power.reduce((a, b) => a + b, 0) * (s.f[1]! - s.f[0]!)).toBeCloseTo(0.5, 1); expect(s.low[20]!).toBeLessThan(s.power[20]!); expect(s.high[20]!).toBeGreaterThan(s.power[20]!);
    let r = 1; expect(dominant(spectrum(Float64Array.from({ length: 4096 }, () => (r = (r * 16807) % 2147483647) / 2147483647), 0.01))).toBeNull();
  });
  it('compares signals', () => { const a = wave(2048, 0.01, 5), b = wave(2048, 0.01, 5, 2, Math.PI); expect(correlation(a, b)).toBeCloseTo(-1, 6); const c = coherence(a, b, 0.01), i = c.f.findIndex((f) => f >= 5); expect(c.value[i]!).toBeGreaterThan(0.95); expect(spectrogram(a, 0.01).t.length).toBeGreaterThan(4); });
  it('averages over a cycle', () => { const p = phaseAverage(wave(5000, 0.01, 0.97), 0.01, 0.97, 24); p.phase.forEach((d, i) => expect(p.value[i]!).toBeCloseTo(Math.sin((d * Math.PI) / 180), 1)); });
  it('separates two patterns by energy', () => { const m = pod(Array.from({ length: 64 }, (_, t) => Float32Array.from({ length: 50 }, (_, x) => 3 * Math.sin(t * 0.7) * Math.sin(x / 8) + Math.sin(t * 1.9) * Math.cos(x / 3))), 1); expect(m[0]!.energy + m[1]!.energy).toBeCloseTo(1, 3); expect(m[0]!.energy).toBeGreaterThan(0.8); expect(m[0]!.f!).toBeCloseTo(0.7 / (2 * Math.PI), 1); });
  it('gives louder noise for faster forces', () => { expect(noise(wave(1000, 0.001, 50, 10), 0.001) - noise(wave(1000, 0.001, 50, 1), 0.001)).toBeCloseTo(20, 6); });
});
describe('fields', () => {
  const N = 10, spin = volume([12, 12, 12], (_x, y, z) => [1, -(z - 6) * 0.1, (y - 6) * 0.1, 0.25], 0.03); // solid rotation about x: vorticity 0.2 per cell = 2 per S
  const mid = (id: string) => field(id, spin, N)[(6 * 12 + 6) * 12 + 6]!;
  it('gets rotation right', () => { expect(mid('vortx')).toBeCloseTo(2, 4); expect(mid('vort')).toBeCloseTo(2, 4); expect(mid('q')).toBeCloseTo(1, 4); expect(mid('l2')).toBeCloseTo(-1, 4); expect(mid('strain')).toBeCloseTo(0, 4); expect(mid('helicity')).toBeCloseTo(2, 4); });
  it('gets turbulence and pressure right', () => { expect(mid('tke')).toBeCloseTo(0.045, 5); expect(mid('uu')).toBeCloseTo(0.03, 5); expect(mid('uv')).toBeCloseTo(0.015, 5); expect(mid('intensity')).toBeCloseTo(Math.sqrt(0.03), 5); expect(mid('prms')).toBeCloseTo(0.2, 5); expect(mid('pskew')).toBeCloseTo(0, 3); expect(mid('loss')).toBeCloseTo(-0.25 - 0.005, 3); });
  it('gets eigenvalues, samples, flow rate and cores right', () => {
    expect(middleEigen(1, 5, 3, 0, 0, 0)).toBeCloseTo(3, 9); expect(sample(field('w', spin, N), spin, 6, 7.25, 6)).toBeCloseTo(0.125, 5); expect(flowRate(spin, N, 0, 6, [0, 2, 2], [12, 6, 7])).toBeCloseTo(0.2, 6);
    const v = volume([5, 40, 40], (_x, y, z) => { const r2 = (y - 14) ** 2 + (z - 22) ** 2, k = (2 * (1 - Math.exp(-r2 / 9))) / Math.max(r2, 1e-6); return [1, -(z - 22) * k, (y - 14) * k, 0]; }), c = cores(v, N, 2)[0]!; expect(c.y).toBeCloseTo(14, 0); expect(c.z).toBeCloseTo(22, 0); expect(c.circulation).toBeGreaterThan(0);
  });
});
describe('vehicle sums', () => {
  it('splits lift between axles', () => { // 100 N up at x = 1 m, 20 N drag at z = 0.5 m, wheelbase 2.5 m, moments about the front contact point
    const a = axleLift([20, 0, 100], [0, 0.5 * 20 - 1 * 100, 0], 2.5); expect(a.rear).toBeCloseTo((100 - 10) / 2.5, 9); expect(a.front + a.rear).toBeCloseTo(100, 9); expect(aeroBalance({ front: -40, rear: -60 })).toBeCloseTo(0.4, 9); expect(aeroBalance({ front: 40, rear: -30 })).toBeNull(); });
  it('solves top speed, coasting and falling', () => { const v = topSpeed(0.6, 1.225, 1e5, 1500, 0.012); expect(0.5 * 1.225 * 0.6 * v ** 3 + 0.012 * 1500 * 9.80665 * v).toBeCloseTo(1e5, 0); const c = coastDown(0.6, 1.225, 1500, 0.012, 30); expect(c.v[c.v.length - 1]!).toBeLessThan(1.1); expect(terminalSpeed(1, 1.225, 80)).toBeCloseTo(Math.sqrt((160 * 9.80665) / 1.225), 9); });
});
