// The four built-in samples, made from simple shapes. +x is forward and +z is up.
import { BoxGeometry, type BufferGeometry, CylinderGeometry, ExtrudeGeometry, Shape, SphereGeometry } from 'three';
import type { ImportedModel, Part } from '../import/types';

const part = (name: string, g: BufferGeometry): Part => ({ name, positions: Float32Array.from(g.getAttribute('position').array), index: g.index ? Uint32Array.from(g.index.array) : null });
/** A side profile in (x, z), given across a width centred on y = 0. */
function profile(points: [number, number][], width: number, round = 0.06): BufferGeometry {
  const s = new Shape(); points.forEach(([x, z], i) => (i ? s.lineTo(x, z) : s.moveTo(x, z))); s.closePath();
  return new ExtrudeGeometry(s, { depth: width - 2 * round, bevelEnabled: true, bevelSize: round, bevelThickness: round, bevelSegments: 4 }).translate(0, 0, -(width / 2 - round)).rotateX(Math.PI / 2);
}
const model = (parts: Part[]): ImportedModel => ({ parts, unit: 1, up: 'z', format: 'sample', via: 'three', notes: [] });

export const SAMPLES = {
  Car: () => model([
    part('Car body', profile([[2.1, 0.3], [2.1, 0.55], [1.9, 0.72], [0.9, 0.86], [0.1, 1.26], [-0.9, 1.28], [-1.75, 0.98], [-2.1, 0.94], [-2.1, 0.36], [-1.9, 0.25], [1.9, 0.22]], 1.7)),
    ...([['front left', 1.32, 0.78], ['front right', 1.32, -0.78], ['rear left', -1.32, 0.78], ['rear right', -1.32, -0.78]] as const).map(([n, x, y]) => part(`Wheel ${n}`, new CylinderGeometry(0.34, 0.34, 0.24, 64).translate(x, y, 0.34))),
  ]),
  Wing: () => {
    const foil: [number, number][] = [], t = 0.14, z = (x: number) => 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4), camber = (x: number) => (x < 0.4 ? 0.125 * (0.8 * x - x * x) * 2 : 0.0556 * (0.2 + 0.8 * x - x * x) * 2);
    for (let i = 0; i <= 40; i++) { const x = (1 - Math.cos((Math.PI * i) / 40)) / 2; foil.push([0.5 - x, camber(x) + z(x)]); }
    for (let i = 39; i > 0; i--) { const x = (1 - Math.cos((Math.PI * i) / 40)) / 2; foil.push([0.5 - x, camber(x) - z(x)]); }
    const s = new Shape(); foil.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
    return model([part('Wing', new ExtrudeGeometry(s, { depth: 4, bevelEnabled: false }).translate(0, 0, -2).rotateX(Math.PI / 2))]);
  },
  Tower: () => model([part('Tower', new BoxGeometry(24, 24, 120).translate(0, 0, 60)), part('Tower base', new BoxGeometry(44, 44, 14).translate(0, 0, 7))]),
  Ball: () => model([part('Ball', new SphereGeometry(0.11, 96, 64))]),
} satisfies Record<string, () => ImportedModel>;
export type SampleName = keyof typeof SAMPLES;

