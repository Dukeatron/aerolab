import { BoxGeometry, CylinderGeometry, Group, Mesh } from 'three';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js';
import { expect, it } from 'vitest';
import { defaults, place } from '../../src/geometry/place';
import { loadModel } from '../../src/import/load';
import { understand } from '../../src/import/understand';
import { BSTRIDE, EMPTY } from '../../src/solver/types';
import { report, runCase } from './gpu';

/** A 4.4 m car, y up, facing +z, as a file would hold it. */
function carFile(): Uint8Array {
  const car = new Group(), add = (name: string, g: BoxGeometry | CylinderGeometry, x: number, y: number, z: number) => { const m = new Mesh(g); m.name = name; m.position.set(x, y, z); car.add(m); };
  add('Body', new BoxGeometry(1.8, 0.6, 4.4), 0, 0.55, 0); add('Cabin', new BoxGeometry(1.5, 0.5, 2), 0, 1.1, -0.2);
  for (const [n, x, z] of [['FL', 0.8, 1.4], ['FR', -0.8, 1.4], ['RL', 0.8, -1.4], ['RR', -0.8, -1.4]] as const) { const g = new CylinderGeometry(0.33, 0.33, 0.22, 48); g.rotateZ(Math.PI / 2); add(`Wheel_${n}`, g, x, 0.33, z); }
  car.updateMatrixWorld(true);
  return new TextEncoder().encode(new OBJExporter().parse(car));
}

it('runs a car from file to forces: oriented, wheels spinning, on moving ground', async () => {
  const m = await loadModel(new Map([['car.obj', carFile()]])); m.up = 'y';
  const u = understand(m, 'car.obj'), p = place(m, defaults(u), 64);
  expect(u).toMatchObject({ type: 'vehicle', forward: 'z', unit: 1 });
  expect(p.size.map((s) => +s.toFixed(2))).toEqual([4.4, 1.82, 1.35]);
  expect(p.wheels).toHaveLength(4); expect(p.tunnel.blockage).toBeLessThan(0.05);
  // The nose (front wheels at +z in the file) must be upstream, and tyre contact patches must move with the ground.
  const f = new Float32Array(p.model.boundary.buffer), w = p.wheels[0]!; let low = Infinity, vx = 0;
  for (let o = 0; o < f.length; o += BSTRIDE) if (p.model.boundary[o] !== EMPTY && p.model.boundary[o + 2] === w.part) { const z = Math.floor(p.model.boundary[o]! / (p.tunnel.dims[0] * p.tunnel.dims[1])); if (z < low) { low = z; vx = f[o + 15]!; } }
  console.log(`[measured] wheel speed at the ground ${(vx / 0.1).toFixed(2)} U; blockage ${(p.tunnel.blockage * 100).toFixed(1)}%; warnings ${JSON.stringify(p.warnings)}`);
  expect(vx).toBeGreaterThan(0.05);
  const r = await runCase(p.model, { U: 0.1, Re: 1e7, ground: 'moving', les: true, wallModel: true }, 4);
  report('box car from OBJ, Preview', r);
  expect(Number.isFinite(r.Cd)).toBe(true); expect(r.Cd).toBeGreaterThan(0); expect(Math.abs(r.Cs)).toBeLessThan(0.1 * r.Cd);
});

it('turns the object, not the air: a plate shows more area as it yaws', async () => {
  const g = new Mesh(new BoxGeometry(2, 0.2, 1)); g.updateMatrixWorld(true);
  const file = new Uint8Array((new STLExporter().parse(g, { binary: true }) as DataView).buffer as ArrayBuffer), m = await loadModel(new Map([['plate.stl', file]])), d = defaults(understand(m));
  const area = (yaw: number) => place(m, { ...d, yaw }, 48).frontal;
  expect(area(0)).toBeCloseTo(0.2, 1); expect(area(90)).toBeCloseTo(2, 1); expect(area(30)).toBeCloseTo(2 * 0.5 + 0.2 * Math.cos(Math.PI / 6), 1);
});
