/** Ahmed body drag measured with this solver (docs/measurements.md) against the published 0.2875. The validation page will replace this. */
const AHMED: readonly [N: number, cd: number][] = [[48, 0.629], [72, 0.571], [96, 0.527], [128, 0.503], [160, 0.476]];
export const PUBLISHED = 0.2875;
/** How far the reference car reads too high on the nearest grid that was checked, in percent. */
export function referenceError(N: number): { N: number; percent: number } {
  const [n, cd] = AHMED.reduce((a, b) => (Math.abs(b[0] - N) < Math.abs(a[0] - N) ? b : a)); return { N: n, percent: Math.round((cd / PUBLISHED - 1) * 100) };
}
