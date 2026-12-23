// SPEC section 12 trend check, first half: a plain box must show clearly more drag than the Ahmed body.
// Usage: scripts/run-ts.sh scripts/trend-check.ts ahmed|box N T
import { ahmed, ahmedBox } from '../src/geometry/analytic';
import { runCase } from '../tests/physics/gpu';
const shape = process.argv[2], N = Number(process.argv[3]), T = Number(process.argv[4] ?? 6);
if ((shape !== 'ahmed' && shape !== 'box') || !(N > 0)) { console.error('usage: trend-check ahmed|box N T'); process.exit(1); }
const m = shape === 'box' ? ahmedBox(N) : ahmed(N), q = 0.005 * m.frontalCells;
const r = await runCase(m, { U: 0.1, Re: 4.29e6, ground: 'moving', les: true, wallModel: true }, T);
const tail = r.samples.slice(r.samples.length >> 1), w = tail.length / 4;
const quarters = [0, 1, 2, 3].map((i) => { const p = tail.slice(i * w, (i + 1) * w); return (p.reduce((a, s) => a + s.total.force[0], 0) / p.length / q).toFixed(3); });
console.log(`${shape} N ${N} T ${T}: Cd ${r.Cd.toFixed(3)} (quarters of the window ${quarters.join(' ')}) Cl ${r.Cl.toFixed(3)} frontal cells ${m.frontalCells}`);
process.exit(0);
