// SPEC section 12 trend check, second half: a rear wing on the sample car must raise rear downforce and drag.
// Controls: the same wing flat, and turned to make lift. A plate and posts above the tail slow the air there at any angle, so the
// flat wing is the baseline for what the angle does: tilting it one way must add rear downforce and the other way must remove it.
// Usage: scripts/run-ts.sh scripts/wing-check.ts [N] [T]
import { BoxGeometry } from 'three';
import { estimate } from '../src/analysis/statistics';
import { axleLift } from '../src/analysis/vehicle';
import { SAMPLES } from '../src/app/samples';
import { defaults, place } from '../src/geometry/place';
import { understand } from '../src/import/understand';
import type { Part } from '../src/import/types';
import { planRun } from '../src/solver/plan';
import { runCase } from '../tests/physics/gpu';

const N = Number(process.argv[2] ?? 96), T = Number(process.argv[3] ?? 12), DEG = Math.PI / 180;
const box = (name: string, g: BoxGeometry): Part => ({ name, positions: Float32Array.from(g.getAttribute('position').array), index: Uint32Array.from(g.index!.array) });
/** 0.40 m chord, 1.5 m span, leading edge (+x) 12 degrees down, on two posts, below roof height so the tunnel stays the same. */
const wing = (deg: number): Part[] => [box('Rear wing', new BoxGeometry(0.4, 1.5, 0.06).rotateY(deg * DEG).translate(-1.85, 0, 1.25)),
  ...[-0.4, 0.4].map((y) => box('Wing post', new BoxGeometry(0.14, 0.06, 0.32).translate(-1.85, y, 1.08)))];
const out: { drag: number; rear: number; front: number; dDrag: number; dRear: number; settled: boolean; dims: string }[] = [];
for (const deg of [null, 12, 0, -12]) {
  const withWing = deg !== null;
  const m = SAMPLES.Car(); if (withWing) m.parts.push(...wing(deg!));
  const d = defaults(understand(m, 'Car')), p = place(m, d, N), plan = planRun(Math.max(...p.size), 120, N, d.ground, 'auto'), r = await runCase(p.model, plan, T);
  const xs = p.wheels.map((w) => w.center[0]), base = Math.max(...xs) - Math.min(...xs), q = 0.005, h2 = p.tunnel.cell ** 2, t = r.samples.map((s) => (s.step * plan.U) / N);
  const ax = r.samples.map((s) => axleLift(s.total.force, s.total.moment, base));
  // Force x area forms in square metres: the wing changes the frontal area, so plain coefficients would mislead.
  const drag = estimate(t, r.samples.map((s) => (s.total.force[0] / q) * h2)), rear = estimate(t, ax.map((a) => (a.rear / q) * h2), 0.01), front = estimate(t, ax.map((a) => (a.front / q) * h2), 0.01);
  out.push({ drag: drag.mean, rear: rear.mean, front: front.mean, dDrag: drag.error, dRear: rear.error, settled: drag.converged, dims: p.tunnel.dims.join('x') });
  console.log(`${deg === null ? 'no wing       ' : deg > 0 ? 'downforce wing' : deg < 0 ? 'reversed wing ' : 'flat wing     '} N ${N} tunnel ${p.tunnel.dims.join('x')}: CdA ${drag.mean.toFixed(3)} ± ${drag.error.toFixed(3)} m2, rear ClA ${rear.mean.toFixed(3)} ± ${rear.error.toFixed(3)}, front ClA ${front.mean.toFixed(3)} ± ${front.error.toFixed(3)}, area ${p.frontal.toFixed(3)} m2${drag.converged ? '' : ', drag not settled'}`);
  if (withWing) { const tail = r.samples.filter((s) => (s.step * plan.U) / N > 4), w = p.model.partNames.indexOf('Rear wing'), mean = (a: number) => tail.reduce((v, s) => v + s.parts[w]!.force[a]!, 0) / tail.length / q * h2; console.log(`the wing alone: CdA ${mean(0).toFixed(3)}, ClA ${mean(2).toFixed(3)}`); }
}
const [a, b, flat, c] = out as [typeof out[0], typeof out[0], typeof out[0], typeof out[0]];
/** Rear downforce gained from x to y, and whether it is more than the combined uncertainty. */
const gain = (x: typeof a, y: typeof a): [number, boolean] => [x!.rear - y!.rear, x!.rear - y!.rear > Math.hypot(x!.dRear, y!.dRear)];
const drag = b!.drag - a!.drag, spec = drag > Math.hypot(a!.dDrag, b!.dDrag) && gain(a, b)[1], tilt = gain(flat, b), back = gain(c, flat), ok = spec && tilt[1] && back[1];
console.log(`SPEC wording: ${spec ? 'pass' : 'FAIL'} (drag ${drag.toFixed(3)} m2, rear downforce ${gain(a, b)[0].toFixed(3)} m2)`);
console.log(`Controls: tilting for downforce adds ${tilt[0].toFixed(3)} m2 (${tilt[1] ? 'pass' : 'FAIL'}); tilting for lift removes ${back[0].toFixed(3)} m2 (${back[1] ? 'pass' : 'FAIL'}); fitting it flat adds ${gain(a, flat)[0].toFixed(3)} m2`);
console.log(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
