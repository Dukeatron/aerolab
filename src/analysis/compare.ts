// When two runs may be compared, and what may be said about the difference (SPEC 6).
import type { RunMeta } from './run';

const ang = (v: number | undefined): string => `${(v ?? 0).toFixed(2)}°`;
/** What stands in the way of an honest percentage. Empty when the runs can be compared. */
export function obstacles(a: RunMeta, b: RunMeta): string[] {
  const o: string[] = [], d = (what: string, x: unknown, y: unknown) => { if (x !== y) o.push(`${what}: ${String(x)} against ${String(y)}`); }, pa = a.placement, pb = b.placement;
  d('Solver', `${a.mode} ${a.solver}`, `${b.mode} ${b.solver}`); d('Grid', `${a.preset} (N ${a.N})`, `${b.preset} (N ${b.N})`); d('Ground', a.ground, b.ground); d('Wheels', pa.spinWheels ? 'spinning' : 'still', pb.spinWheels ? 'spinning' : 'still'); d('Surface air', a.wallModel ? 'turbulent' : 'smooth', b.wallModel ? 'turbulent' : 'smooth'); d('Wind near ground', a.wind, b.wind);
  d('Wind angle', ang(pa.yaw), ang(pb.yaw)); d('Nose angle', ang(pa.pitch), ang(pb.pitch)); d('Roll', ang(pa.roll), ang(pb.roll)); if (Math.abs(a.size[0] / b.size[0] - 1) > 0.1) o.push(`Tunnel: sized for ${a.size[0].toPrecision(3)} m against ${b.size[0].toPrecision(3)} m`); return o;
}
export interface Difference { /** From a to b, in the unit of the quantity. */ change: number; percent: number | null; clear: boolean; text: string }
export function difference(a: RunMeta, b: RunMeta, id: string): Difference | null {
  const x = a.numbers[id], y = b.numbers[id]; if (!x || !y) return null; const change = y[0] - x[0], room = x[1] !== undefined && y[1] !== undefined ? Math.hypot(x[1], y[1]) : NaN, settled = a.settled && b.settled, clear = settled && Number.isFinite(room) && Math.abs(change) > room, ok = !obstacles(a, b).length, percent = ok && clear && Math.abs(x[0]) > 3 * (x[1] ?? 0) ? (change / Math.abs(x[0])) * 100 : null;
  return { change, percent, clear, text: !ok ? 'Different settings' : !settled ? 'Not settled' : !Number.isFinite(room) ? 'No ± for this' : !clear ? 'No clear difference' : percent === null ? 'Near zero' : `${percent > 0 ? '+' : '−'}${Math.abs(percent).toFixed(Math.abs(percent) < 10 ? 1 : 0)}%` };
}
