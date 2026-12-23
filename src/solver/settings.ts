import type { SurfaceAirflow } from './types';

export const RE_TURBULENT = 3e5;
export const RE_LES = 1000;

/** SPEC 5.2: the wall model assumes a turbulent surface layer, so it must match the object. */
export function wallModelFor(choice: SurfaceAirflow, Re: number): boolean {
  return choice === 'auto' ? Re >= RE_TURBULENT : choice === 'turbulent';
}
export const sensitiveToSurface = (Re: number): boolean => Re >= 1e5 && Re <= 1e6;
export const lesFor = (Re: number): boolean => Re >= RE_LES;

/** Lattice speed: 0.1, lowered until tau0 <= 1 for tiny or very slow objects. */
export function latticeSpeed(N: number, Re: number): number {
  const uMax = (0.5 * Re) / (3 * N);
  return Math.min(0.1, uMax);
}
export const tau0For = (U: number, N: number, Re: number): number => (3 * U * N) / Re + 0.5;
