// Guesses what a model is and how it stands (SPEC 4.2). Every guess is a default the user can change.
import type { ImportedModel, Part } from './types';

export type ObjectType = 'vehicle' | 'flying' | 'standing' | 'free';
export type Vec3 = [number, number, number];
export interface Box { min: Vec3; max: Vec3 }
export interface Understanding {
  type: ObjectType;
  /** Indices of parts that look like scenery, with the reason. */
  hidden: { part: number; why: string }[];
  /** Metres per file unit. */
  unit: number; unitKnown: boolean;
  up: 'x' | 'y' | 'z'; forward: 'x' | 'y' | 'z';
  /** Parts that look like wheels. */
  wheels: number[];
  /** km/h */
  speed: number;
}
export const SPEED: Record<ObjectType, number> = { vehicle: 120, flying: 200, standing: 60, free: 50 };

export function bounds(parts: readonly Part[]): Box {
  const b: Box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const p of parts) for (let i = 0; i < p.positions.length; i++) {
    const v = p.positions[i]!, a = i % 3; if (v < b.min[a]!) b.min[a] = v; if (v > b.max[a]!) b.max[a] = v;
  }
  return b;
}
const join = (a: Box, b: Box): Box => ({ min: a.min.map((v, i) => Math.min(v, b.min[i]!)) as Vec3, max: a.max.map((v, i) => Math.max(v, b.max[i]!)) as Vec3 });
export const size = (b: Box): Vec3 => [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];

const word = (list: string) => new RegExp(`(^|[^a-z])(${list})s?([^a-z]|$)`, 'i');
const SCENERY = word('floor|ground|backdrop|background|plane|skybox|sky|stand|pedestal|turntable|studio|environment|shadow|podium');
const WHEEL = /wheel|tyre|tire|(^|[^a-z])rim/i, NOT_WHEEL = /steering|wheel.?(arch|well|house)|entire/i;
const NAMES: [ObjectType, RegExp][] = [
  ['vehicle', word('car|truck|lorry|van|bike|bicycle|motorcycle|vehicle|chassis|bumper|bonnet|windshield|windscreen|headlight|gt3|sedan|suv|kart')],
  ['flying', word('aircraft|airplane|aeroplane|plane|wing|fuselage|aileron|drone|quadcopter|propeller|rocket|missile|glider|helicopter|airfoil|aerofoil|ball')],
  ['standing', word('building|tower|house|skyscraper|sign|billboard|tree|person|human|chimney|bridge|mast|statue')],
];

export function understand(m: ImportedModel, fileName = ''): Understanding {
  const split = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-.0-9]+/g, ' ');
  const boxes = m.parts.map((p) => bounds([p])), none = bounds([]);
  // The box around all parts but one, from running unions: reading every corner again for each part takes minutes with many parts.
  const before = [none], after = [none]; for (const b of boxes) before.push(join(before.at(-1)!, b)); for (const b of [...boxes].reverse()) after.push(join(after.at(-1)!, b));
  const without = (i: number): Vec3 => size(join(before[i]!, after[boxes.length - 1 - i]!)), diag = Math.hypot(...size(before.at(-1)!));
  // Scenery: large flat sheets, or things named as such, but never everything.
  let hidden = m.parts.flatMap((p, part) => {
    if (m.parts.length < 2) return [];
    const s = size(boxes[part]!).sort((a, b) => a - b), others = without(part);
    const flat = s[0]! < 0.02 * s[2]! && s[1]! > 0.5 * s[2]!, bigger = Math.hypot(...s) > 1.3 * Math.hypot(...others);
    if (flat && bigger) return [{ part, why: 'A large flat sheet around the model' }];
    if (SCENERY.test(split(p.name)) && (flat || Math.hypot(...s) > 0.5 * diag)) return [{ part, why: `Named "${p.name}"` }];
    return [];
  });
  if (hidden.length === m.parts.length) hidden = [];
  const gone = new Set(hidden.map((h) => h.part)), kept = m.parts.filter((_, i) => !gone.has(i)), s = size(boxes.reduce((a, b, i) => (gone.has(i) ? a : join(a, b)), none));
  const wheels = m.parts.flatMap((p, i) => (!gone.has(i) && WHEEL.test(p.name) && !NOT_WHEEL.test(p.name) ? [i] : []));
  const ax = ['x', 'y', 'z'] as const, up = m.up ?? 'z', u = ax.indexOf(up), [a, b] = [0, 1, 2].filter((i) => i !== u) as [number, number];
  const text = split([fileName, ...kept.map((p) => p.name)].join(' ')), long = Math.max(s[a]!, s[b]!), short = Math.min(s[a]!, s[b]!);
  let type: ObjectType = wheels.length >= 2 ? 'vehicle' : NAMES.find(([, r]) => r.test(text))?.[0] ?? 'free';
  if (type === 'free' && s[u]! > 2.5 * long) type = 'standing';
  // Wings span across the flow; vehicles are longest along it.
  const forward = ax[type === 'flying' && s[u]! < 0.35 * long && short < 0.5 * long ? (s[a]! <= s[b]! ? a : b) : s[a]! >= s[b]! ? a : b]!;
  let unit = m.unit ?? 0; const L = Math.max(...s);
  if (!unit) {
    const [lo, hi] = { vehicle: [1.2, 20], flying: [0.2, 80], standing: [1, 400], free: [0.05, 20] }[type];
    unit = [1, 1e-3, 1e-2, 0.0254, 0.3048].find((k) => L * k >= lo! && L * k <= hi!) ?? { vehicle: 4.5, flying: 10, standing: 30, free: 1 }[type] / L;
  }
  return { type, hidden, unit, unitKnown: m.unit !== null, up, forward, wheels, speed: SPEED[type] };
}
