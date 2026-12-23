// Averages, uncertainty and convergence exactly as SPEC section 6 defines them. Pure functions.

/** Two-sided 95% Student t for 1 to 30 degrees of freedom. */
const T95 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042];
export const DISCARD = 4;
export interface Estimate { mean: number; /** Half-width of the 95% interval; Infinity until two blocks exist. */ error: number; blocks: number; converged: boolean }

/**
 * `time` is in body lengths of flow (S). The first 4 S are dropped and the rest averaged in blocks of 1 S.
 * Drag converges on relative limits of 2%; pass `absolute` for lift, which can be near zero.
 */
export function estimate(time: ArrayLike<number>, value: ArrayLike<number>, absolute?: number): Estimate {
  const sum: number[] = [], n: number[] = []; let last = 0;
  for (let i = 0; i < time.length; i++) {
    const b = Math.floor(time[i]! - DISCARD - 1e-9); last = time[i]!; if (b < 0) continue;
    sum[b] = (sum[b] ?? 0) + value[i]!; n[b] = (n[b] ?? 0) + 1;
  }
  const full = Math.max(0, Math.floor(last - DISCARD + 1e-6)), m = Array.from({ length: Math.min(full, sum.length) }, (_, b) => (n[b] ? sum[b]! / n[b]! : NaN)).filter(Number.isFinite), k = m.length;
  const avg = (a: number[]): number => a.reduce((x, y) => x + y, 0) / a.length;
  if (!k) return { mean: value.length ? value[value.length - 1]! : NaN, error: Infinity, blocks: 0, converged: false };
  const mean = avg(m); if (k < 2) return { mean, error: Infinity, blocks: k, converged: false };
  const sd = Math.sqrt(m.reduce((a, x) => a + (x - mean) ** 2, 0) / (k - 1)), error = ((T95[k - 2] ?? 1.96) * sd) / Math.sqrt(k);
  const half = Math.floor(k / 2), drift = Math.abs(avg(m.slice(0, half)) - avg(m.slice(k - half))), limit = absolute ?? 0.02 * Math.abs(mean);
  return { mean, error, blocks: k, converged: k >= 4 && error < limit && drift < limit };
}

export interface Reference { /** m/s */ speed: number; /** m² */ area: number; density: number }
export const dynamicPressure = (r: Reference): number => 0.5 * r.density * r.speed ** 2;
export const newtons = (coefficient: number, r: Reference): number => coefficient * dynamicPressure(r) * r.area;
export const kgf = (n: number): number => n / 9.80665;
/** Lattice force to coefficient. `area` in cells squared. */
export const coefficient = (force: number, U: number, area: number): number => force / (0.5 * U * U * area);
