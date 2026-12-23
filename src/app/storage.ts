// How much of the changing flow to keep (SPEC 7.6).
import type { Level } from '../analysis/run';

/** Most snapshots of one run, the largest share of a run in bytes, and the free space below which none are kept. */
export const SNAPSHOTS = { most: 200, budget: 5e9, floor: 20e9 };
const WANT: Record<Level, number> = { Everything: 200, Standard: 24, Light: 0 };
export function snapshotCount(level: Level, halfCells: number, free: number): { count: number; note: string } {
  const each = halfCells * 8, budget = Math.min(SNAPSHOTS.budget, Math.max(0, free - SNAPSHOTS.floor) / 2), count = Math.min(WANT[level], Math.floor(budget / each));
  return { count, note: count < WANT[level] ? (count ? `Only ${count} pictures of the flow were kept, to stay within the space set aside.` : 'No pictures of the flow over time were kept, because the disk is nearly full.') : '' };
}
export const snapshotPlan = async (level: Level, half: readonly number[]): Promise<{ count: number; note: string }> => snapshotCount(level, half[0]! * half[1]! * half[2]!, await window.aero.runs.free());
/** Expected size of a saved run in bytes, for `cells` in the whole tunnel. */
export const runBytes = (level: Level, cells: number, free: number): number => cells / 8 * 24 + cells * 0.12 * 24 + cells + snapshotCount(level, cells / 8, free).count * cells;
