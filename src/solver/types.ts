export type Ground = 'moving' | 'fixed' | 'none';
export type SurfaceAirflow = 'auto' | 'smooth' | 'turbulent';

/** Words per boundary-cell record: cell, mask, part, normal(3), q(9, unorm16 pairs), wall velocity(3), thin(1), pad(1). */
export const BSTRIDE = 20;
/** Walls thinner than this many cells use the mass-conserving wall model (word 18 of the record). */
export const THIN = 5;
/** Boundary records are padded per part to this size, so each group belongs to exactly one part. */
export const GROUP = 256;
/** Words per force record: F(3) density | M(3) shear | pressure share of F(3) slip. */
export const FSTRIDE = 12;
export const EMPTY = 0xffffffff;

export interface VoxelModel {
  dims: [number, number, number];
  /** Cells along the reference length S. */
  N: number;
  /** Metres per cell. */
  cell: number;
  /** 0 air, 1 solid, 2 air touching a solid. x runs fastest, then y, then z. */
  flags: Uint8Array;
  /** Boundary records sorted and padded by part. Record word 0 is the global cell index. */
  boundary: Uint32Array<ArrayBuffer>;
  partCount: number;
  partNames: string[];
  /** Projected frontal area in cells squared. */
  frontalCells: number;
  /** Moment reference point, in cells. */
  refPoint: [number, number, number];
}

export interface RunSettings {
  /** Lattice speed. */
  U: number;
  Re: number;
  ground: Ground;
  les: boolean;
  wallModel: boolean;
  /** Natural wind profile: u(z) = U (z / zref)^alpha, zref in cells. */
  wind?: { alpha: number; zref: number };
  precision?: 'f16' | 'f32';
  /** Force a smaller binding limit, to exercise slab splitting. */
  maxBinding?: number;
  /** Lower bound for tau0, used by the stability retry. */
  minTau0?: number;
  /** Leave the wall model off for the first body length of flow, which is never averaged. */
  gentleStart?: boolean;
  /** Tests only: wrap in x, with no inlet, outlet or sponge. */
  periodicX?: boolean;
}

export interface PartForces {
  part: number;
  force: [number, number, number];
  moment: [number, number, number];
  /** Share of the force acting along the surface normal (estimate). */
  pressure: [number, number, number];
}
