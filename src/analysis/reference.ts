/** Ahmed body drag measured with this solver (docs/measurements.md) against the published 0.2875. The validation page replaces this once it has run on this Mac. */
const AHMED: readonly [N: number, cd: number][] = [[48, 0.629], [72, 0.571], [96, 0.527], [128, 0.503], [160, 0.476]];
export const PUBLISHED = 0.2875;
export type CheckId = 'slow' | 'fast' | 'ahmed';
/** Reference shapes with published drag. */
export const CHECKS: { id: CheckId; name: string; published: number; source: string; about: string }[] = [
  { id: 'slow', name: 'Slow sphere', published: 1.09, source: 'open air, Re 100', about: 'Tests thick, smooth air.' },
  { id: 'fast', name: 'Fast sphere', published: 0.5, source: 'smooth sphere, Re 100,000', about: 'Tests a ball in flight.' },
  { id: 'ahmed', name: 'Reference car', published: PUBLISHED, source: 'Ahmed body, 25° slant, Ahmed and Ramm 1984', about: 'Tests a simple car shape near the ground.' },
];
export interface CheckResult { id: CheckId; N: number; preset: string; cd: number; error: number; cl: number; when: string; chip: string; solver: string }
/** How far the reference car reads too high on the nearest grid that was checked, in percent. Checks made on this Mac come first. */
export function referenceError(N: number, mine: readonly CheckResult[] = []): { N: number; percent: number; here: boolean } {
  const own = mine.filter((c) => c.id === 'ahmed').sort((a, b) => Math.abs(a.N - N) - Math.abs(b.N - N))[0]; if (own) return { N: own.N, percent: Math.round((own.cd / PUBLISHED - 1) * 100), here: true };
  const [n, cd] = AHMED.reduce((a, b) => (Math.abs(b[0] - N) < Math.abs(a[0] - N) ? b : a)); return { N: n, percent: Math.round((cd / PUBLISHED - 1) * 100), here: false };
}
