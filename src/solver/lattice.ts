// D3Q19 lattice, in the same order as reference/reference_lbm.c. Opposites are paired: (1,2)(3,4)...
export const Q = 19;
export const C: readonly (readonly [number, number, number])[] = [
  [0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
  [1, 1, 0], [-1, -1, 0], [1, 0, 1], [-1, 0, -1], [0, 1, 1], [0, -1, -1],
  [1, -1, 0], [-1, 1, 0], [1, 0, -1], [-1, 0, 1], [0, 1, -1], [0, -1, 1],
];
export const W: readonly number[] = C.map(([a, b, c]) => {
  const s = Math.abs(a) + Math.abs(b) + Math.abs(c);
  return s === 0 ? 1 / 3 : s === 1 ? 1 / 18 : 1 / 36;
});
export const opp = (i: number): number => (i === 0 ? 0 : i & 1 ? i + 1 : i - 1);
export const dirOf = (a: number, b: number, c: number): number =>
  C.findIndex((v) => v[0] === a && v[1] === b && v[2] === c);

/** Populations are split over three buffers so a stage stays within 10 storage bindings. */
export const SPLIT = [7, 6, 6] as const;
export const bufferOf = (i: number): [buffer: number, slot: number] =>
  i < 7 ? [0, i] : i < 13 ? [1, i - 7] : [2, i - 13];

/** Shifted equilibrium, feq - w. */
export function feq(i: number, d: number, ux: number, uy: number, uz: number): number {
  const c = C[i]!;
  const cu = 3 * (c[0] * ux + c[1] * uy + c[2] * uz);
  return W[i]! * (d + (1 + d) * (cu + 0.5 * cu * cu - 1.5 * (ux * ux + uy * uy + uz * uz)));
}
