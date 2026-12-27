// Puts any field from the catalogue on the slice, the object, or a 3D outline.
import { airField, CATALOGUE, Context, fieldScale } from '../analysis/catalogue';
import { fieldDef } from '../analysis/fields';
import type { RunData } from '../analysis/run';
import { surfaceField, SURFACES } from '../analysis/surface';
import type { Custom, View } from '../render/view';
import { current, look, theView } from './engine';
import { get, set, useApp } from './store';

let made: { r: RunData; x: Context } | null = null;
/** One shared context per run and speed, so nothing is worked out twice. */
export function contextOf(r: RunData, kmh = r.meta.kmh): Context { if (made?.r !== r || made.x.kmh !== kmh) made = { r, x: new Context(r, kmh) }; return made.x; }

/** Drops kept values after an input such as mass has changed. */
export const forget = (): void => { made = null; };

/** Air values as a texture: value times weight, then weight. Solid cells weigh nothing, so they never bleed into the air. */
export function airTexture(r: RunData, v: Float32Array): Float16Array<ArrayBuffer> { const o = new Float16Array(v.length * 2), d = r.half.data; for (let i = 0; i < v.length; i++) if (d[12 * i + 4]! + d[12 * i + 5]! + d[12 * i + 6]! > 0) { o[2 * i] = v[i]!; o[2 * i + 1] = 1; } return o; }
/** Surface values spread into the half-resolution cells around them. */
export function surfaceTexture(r: RunData, v: Float32Array): Float16Array<ArrayBuffer> {
  const [X, Y, Z] = r.half.region.size, [NX, NY] = r.meta.dims, s = new Float32Array(X * Y * Z), w = new Float32Array(X * Y * Z), o = new Float16Array(X * Y * Z * 2);
  r.surface.cells.forEach((k, c) => { const x = (k % NX) >> 1, y = (Math.floor(k / NX) % NY) >> 1, z = Math.floor(k / NX / NY) >> 1; for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const a = x + dx, b = y + dy, q = z + dz; if (a < 0 || b < 0 || q < 0 || a >= X || b >= Y || q >= Z) continue; const i = (q * Y + b) * X + a, g = dx || dy || dz ? 0.03 : 1; s[i]! += g * v[c]!; w[i]! += g; } });
  for (let i = 0; i < w.length; i++) if (w[i]!) { o[2 * i] = s[i]! / w[i]!; o[2 * i + 1] = 1; } return o;
}
/** A range that shows the middle 98% of the values, rounded, and even about zero for signed fields. */
export function rangeOf(v: Float32Array, signed: boolean): [number, number] {
  const step = Math.max(1, Math.floor(v.length / 200_000)), s: number[] = []; for (let i = 0; i < v.length; i += step) if (v[i] !== 0) s.push(v[i]!); if (!s.length) return [signed ? -1 : 0, 1]; s.sort((a, b) => a - b); const at = (q: number) => s[Math.floor(q * (s.length - 1))]!;
  const nice = (x: number) => { if (!x) return 0; const p = 10 ** Math.floor(Math.log10(Math.abs(x))), m = Math.abs(x) / p; return Math.sign(x) * p * ([1, 1.5, 2, 3, 4, 5, 6, 8, 10].find((q) => q >= m - 1e-9) ?? 10); };
  if (signed) { const m = nice(Math.max(Math.abs(at(0.01)), Math.abs(at(0.99)))) || 1; return [-m, m]; } const hi = nice(at(0.99)) || 1, lo = at(0.01); return [lo > 0.5 * hi ? lo : Math.min(0, lo), hi];
}
export function fieldOf(r: RunData, entry: string, kmh: number): { value: Float32Array; custom: Custom; texture: Float16Array<ArrayBuffer> } | null {
  const e = CATALOGUE.find((q) => q.id === entry); if (!e) return null; const x = contextOf(r, kmh), f = e.value(x); if (f.kind !== 'field') return null; const air = f.where === 'air', d = air ? fieldDef(f.id) : SURFACES.find((s) => s.id === f.id)!, value = air ? airField(x, f.id) : surfaceField(f.id, r), [lo, hi] = rangeOf(value, d.signed);
  return { value, custom: { id: entry, name: e.name, unit: e.unit, where: f.where, signed: d.signed, lo, hi, k: fieldScale(d.unit, x) }, texture: air ? airTexture(r, value) : surfaceTexture(r, value) };
}
export function paintOn(view: View, r: RunData, entry: string, kmh: number): Custom | null { const f = fieldOf(r, entry, kmh); if (!f) return null; view.setCustom(f.texture, r.half.region.size); return f.custom; }
/** Shows a catalogue field in the 3D view and closes the Data Explorer. */
export function show(entry: string, as?: 'slice' | 'iso'): void {
  const r = current(), v = theView(); if (!r || !v) return; const c = paintOn(v, r, entry, get().kmh); if (!c) return;
  set({ sheet: '' }); look({ custom: c, average: true, view: c.where === 'surface' ? 'surface' : as ?? 'slice', level: c.signed ? c.hi * 0.4 : (c.lo + c.hi) / 2 });
}
// A run that has left the screen is let go, so a new one does not have to share the memory with it.
// Keep a painted field up to date while a run goes on, with its range locked so colours keep their meaning.
useApp.subscribe((s, old) => { if (s.data !== old.data && !current()) forget(); if (s.data === old.data || !s.look.custom) return; const r = current(), v = theView(); if (r && v) { const f = fieldOf(r, s.look.custom.id, s.kmh); if (f) v.setCustom(f.texture, r.half.region.size); } });
