// Compares the friction the wall model asks for with the friction the scheme applies, on the Ahmed body's flat faces.
// Usage: scripts/run-ts.sh scripts/ahmed-friction.ts N T
import { ahmed } from '../src/geometry/analytic';
import { LbmSolver } from '../src/solver/lbm';
import { device } from '../tests/physics/gpu';
const N = Number(process.argv[2] ?? 96), T = Number(process.argv[3] ?? 5), U = 0.1, m = ahmed(N, true), d = await device();
const s = await LbmSolver.create(d, m, { U, Re: 4.29e6, ground: 'moving', les: true, wallModel: true });
const steps = (T * N) / U, b = s.slabs[0]!, q = 0.5 * U * U * m.frontalCells, [NX, NY, NZ] = m.dims, h = 1.044 / N;
const fl = new Float32Array(b.boundaryData.buffer), face: Record<string, number[]> = {};
let samples = 0;
while (s.steps < steps) {
  await s.slice(Math.max(1, Math.min(32, Math.round(4e7 / m.flags.length))));
  if (s.steps < steps / 2) continue;
  const r = d.createBuffer({ size: b.force!.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }), e = d.createCommandEncoder();
  e.copyBufferToBuffer(b.force!, 0, r, 0, r.size); d.queue.submit([e.finish()]); await r.mapAsync(GPUMapMode.READ);
  const F = new Float32Array(r.getMappedRange()); samples++;
  for (let j = 0; j < b.bcount; j++) {
    const o = j * 20, k = b.boundaryData[o]!; if (k === 0xffffffff || b.boundaryData[o + 2] !== 1) continue;
    const X = ((k % NX) + 0.5) * h - 1.044, y = Math.floor(k / NX) % NY, z = Math.floor(k / NX / NY);
    if (X < 0.2 || X > 0.75) continue;                       // well inside the flat part
    const n = [fl[o + 3]!, fl[o + 4]!, fl[o + 5]!], flat = Math.max(Math.abs(n[1]!), Math.abs(n[2]!)) > 0.999;
    const name = !flat ? 'edges' : Math.abs(n[1]!) > 0.9 ? 'sides' : n[2]! > 0 ? 'roof' : 'floor';
    const a = (face[name] ??= [0, 0, 0, 0]), w = j * 12;
    a[0]! += F[w]! / 2; a[1]! += F[w + 7]! / 2; a[2]! += F[w + 11]! / 2 / U; a[3]!++;
    void y; void z;
  }
  r.unmap(); r.destroy();
}
console.log(`N ${N} T ${T}, flat part of the body only (0.2 to 0.75 m), as contributions to Cd:`);
for (const [n, a] of Object.entries(face)) console.log(`  ${n.padEnd(6)} applied ${(a[0]! / samples / q).toFixed(4)}  wanted by the log law ${(a[1]! / samples / q).toFixed(4)}  ratio ${(a[0]! / a[1]!).toFixed(1)}  near-wall speed ${(a[2]! / a[3]!).toFixed(2)} U  cells ${a[3]! / samples}`);
process.exit(0);
