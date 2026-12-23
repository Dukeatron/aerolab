// Draws a scene: the 3D views underneath, and all words and arrows on one flat canvas above. A film is the same two layers put together.
import { Vector3 } from 'three';
import type { RunData } from '../analysis/run';
import { axles, centreOfPressure, meanTotals } from '../analysis/forces';
import { scales } from '../analysis/run';
import { type FlowSource, StoredFlow } from '../render/field';
import { type FlowPlace, type Look, View } from '../render/view';
import { type Scene, SMALL, weight } from './scenes';

export interface Side { r: RunData; shape: { positions: Float32Array; index: Uint32Array; size: readonly number[] } }
const INK = '#f2f4f5', DIM = '#a9b0b7', UP = '#f08a4b', DOWN = '#6aaaf5', ease = (t: number): number => { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); };
interface Arrow { from: number[]; dir: number[]; label: string; colour: string }
export class Stage {
  readonly views: View[]; private readonly flows: StoredFlow[]; private bound: FlowSource | null = null; private readonly arrows: Arrow[]; particles = 40_000; divider = 0.5; laser: [number, number] | null = null; blank = false;
  constructor(d: GPUDevice, canvases: HTMLCanvasElement[], readonly sides: Side[]) {
    this.flows = sides.map((s) => new StoredFlow(d, s.r.half, s.r.solid, s.r.meta.dims));
    this.views = sides.map((s, i) => { const v = new View(d, canvases[i]!); v.setShape(s.shape.positions, s.shape.index, s.shape.size, true); v.setFlow(this.flows[i]!, this.place(s)); return v; }); this.arrows = this.forces(sides[0]!.r);
  }
  private place(s: Side): FlowPlace { const m = s.r.meta; return { cell: m.cell, shift: m.shift, dims: m.dims, ground: m.ground }; }
  /** Shows a running solver instead of the stored flow, or goes back with null. */
  live(f: { field: FlowSource; at: FlowPlace } | null): void { if ((f?.field ?? null) === this.bound) return; this.bound = f?.field ?? null; if (f) this.views[0]!.setFlow(f.field, f.at); else this.views[0]!.setFlow(this.flows[0]!, this.place(this.sides[0]!)); }
  private forces(r: RunData): Arrow[] {
    const m = r.meta, s = scales(m), F = meanTotals(r), S = Math.max(...m.size), kg = (n: number) => weight((n * s.F) / 9.80665);
    if (m.type === 'vehicle') { const a = axles(r); if (!a) return []; const top = Math.max(Math.abs(a.front), Math.abs(a.rear)) || 1; return ([[a.frontX, a.front], [a.frontX + a.wheelbase, a.rear]] as const).map(([x, f]) => { const L = S * 0.26 * Math.max(0.15, Math.abs(f) / top), z = m.size[2] * 1.04; return f > 0 ? { from: [x, m.size[1] / 2, z], dir: [0, 0, L], label: kg(f), colour: UP } : { from: [x, m.size[1] / 2, z + L], dir: [0, 0, -L], label: kg(f), colour: DOWN }; }); }
    const p = centreOfPressure(m, F, F.slice(3)).map((v, a) => Math.max(0, Math.min(m.size[a]!, v))); if (m.type === 'standing') return [{ from: [-0.38 * S, p[1]!, p[2]!], dir: [0.36 * S, 0, 0], label: kg(F[0]!), colour: UP }];
    const up = F[2]! > 0; return [up ? { from: [p[0]!, p[1]!, m.size[2]], dir: [0, 0, 0.32 * S], label: kg(F[2]!), colour: UP } : { from: [p[0]!, p[1]!, m.size[2] + 0.32 * S], dir: [0, 0, -0.32 * S], label: kg(F[2]!), colour: DOWN }];
  }
  /** Camera for a scene at time t, 0 to 1. The object sits above the words. */
  private aim(v: View, s: Scene, t: number, size: readonly number[]): void {
    v.frame(); const p = v.camera.pose, D = Math.hypot(...size), tall = size[2]! > 1.2 * Math.max(size[0]!, size[1]!), c: [number, number, number] = [size[0]! / 2, size[1]! / 2, size[2]! / 2 - (tall ? 0.1 : 0.17) * D]; let az = -2.3, el = 0.24, dist = 1.75; const go = ease(t);
    if (s.id === 'object') az = -2.7 + 1.1 * t; if (s.id === 'air') { az = -2.55 + 1.25 * go; el = 0.2; dist = 1.8; } if (s.id === 'pressure') { az = -2.75 + 0.7 * go; el = 0.3; dist = 1.6; } if (s.id === 'drag') { az = -0.95 - 0.35 * go; el = 0.26; dist = 2.2; c[0] += 0.22 * D; } if (s.id === 'force') { az = -1.95 + 0.25 * go; el = 0.12; dist = 2; } if (s.id === 'compare') { az = -2.2; dist = 1.7; }
    if (tall && s.id !== 'compare') { dist *= 1.12; const k = (s.id === 'summary' ? 0.62 : 0.42) * D; c[0] -= k * -Math.sin(az); c[1] -= k * Math.cos(az); } // tall things stand to the right of the words
    v.camera.pose = { ...p, az, el, dist: dist * D, target: c };
  }
  private look(s: Scene): Look { const view = s.id === 'air' ? 'air' : s.id === 'pressure' || s.id === 'compare' ? 'surface' : s.id === 'drag' ? 'wake' : 'iso'; return { view, axis: 1, at: 0.5, scale: 'pressure', average: !this.bound, dark: true, particles: this.particles, rake: null, custom: null, tilt: 0, level: 0 }; }
  /** Draws scene `s` at share `t` of its length, words included, onto `out`. */
  draw(s: Scene, t: number, out: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, whole: boolean): void {
    const W = out.canvas.width, H = out.canvas.height, both = s.id === 'compare' && this.views.length > 1; this.views.forEach((v, i) => { if (i && !both) return; if (whole) v.fixed = [W, H]; this.aim(v, s, t, this.sides[0]!.shape.size); v.draw(this.look(s), !!this.bound && i === 0); });
    out.clearRect(0, 0, W, H);
    if (whole) { out.drawImage(this.views[0]!.canvas, 0, 0, W, H); if (both) { const x = Math.round(W * this.divider); out.save(); out.beginPath(); out.rect(0, 0, x, H); out.clip(); out.drawImage(this.views[1]!.canvas, 0, 0, W, H); out.restore(); } } this.words(s, t, out, W, H, both);
  }
  private words(s: Scene, t: number, g: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, W: number, H: number, both: boolean): void {
    if (this.blank) { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); return; } const u = H / 1080, font = (px: number, w = 600) => { g.font = `${w} ${px * u}px -apple-system, system-ui, sans-serif`; }, M = 96 * u, fade = g.createLinearGradient(0, H - 470 * u, 0, H); fade.addColorStop(0, 'rgba(18,20,22,0)'); fade.addColorStop(0.55, 'rgba(18,20,22,.82)'); fade.addColorStop(1, 'rgba(18,20,22,.95)'); g.fillStyle = fade; g.fillRect(0, H - 470 * u, W, 470 * u); g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    const wrap = (text: string, width: number): string[] => { const o: string[] = []; let l = ''; for (const w of text.split(' ')) { if (l && g.measureText(`${l} ${w}`).width > width) { o.push(l); l = w; } else l = l ? `${l} ${w}` : w; } return [...o, l]; };
    if (s.id === 'force') this.drawArrows(g, W, H, u, ease(t * 6)); g.textAlign = 'left'; let y = H - 120 * u;
    if (s.figures) { font(56); g.fillStyle = INK; g.fillText(s.line, M, y - 260 * u); const n = s.figures.length, w = (W - 2 * M) / 3; s.figures.forEach((f, i) => { let px = 104; font(px, 700); const k = g.measureText(f.value).width; if (k > w - 40 * u) font((px *= (w - 40 * u) / k), 700); g.fillStyle = INK; g.fillText(f.value, M + i * w, y - 90 * u); font(38, 400); g.fillStyle = DIM; g.fillText(f.label, M + i * w, y - 30 * u); }); }
    else { if (s.compare) { font(42, 400); g.fillStyle = DIM; g.fillText(s.compare, M, y); y -= 68 * u; } font(58); g.fillStyle = INK; for (const l of wrap(s.line, W - 2 * M).reverse()) { g.fillText(l, M, y); y -= 72 * u; } if (s.figure) { font(168, 700); g.fillStyle = INK; g.fillText(s.figure, M - 8 * u, y - 18 * u); } }
    if (s.technical) { font(36, 400); g.fillStyle = DIM; g.textAlign = 'right'; g.fillText(s.technical, W - M, 90 * u); } font(32, 400); g.fillStyle = DIM; g.textAlign = 'right'; g.fillText(SMALL, W - M, H - 44 * u);
    if (both) { const x = W * this.divider; g.fillStyle = INK; g.fillRect(x - 2 * u, 0, 4 * u, H * 0.66); g.beginPath(); g.arc(x, H * 0.42, 26 * u, 0, 7); g.fill(); g.fillStyle = '#121416'; font(30); g.textAlign = 'center'; g.fillText('↔', x, H * 0.42 + 10 * u); font(40); g.fillStyle = INK; g.textAlign = 'right'; g.fillText('Before', x - 40 * u, 100 * u); g.textAlign = 'left'; g.fillText('New', x + 40 * u, 100 * u); }
    if (this.laser) { const [x, z] = [this.laser[0] * W, this.laser[1] * H], r = g.createRadialGradient(x, z, 0, x, z, 26 * u); r.addColorStop(0, '#fff'); r.addColorStop(0.25, '#ff3b30'); r.addColorStop(1, 'rgba(255,59,48,0)'); g.fillStyle = r; g.beginPath(); g.arc(x, z, 26 * u, 0, 7); g.fill(); }
  }
  private drawArrows(g: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, W: number, H: number, u: number, grow: number): void {
    const on = (p: number[]): [number, number] => { const q = new Vector3(...(p as [number, number, number])).applyMatrix4(this.views[0]!.camera.matrix); return [((q.x + 1) / 2) * W, ((1 - q.y) / 2) * H]; };
    for (const a of this.arrows) {
      const [x0, y0] = on(a.from), [x1, y1] = on(a.from.map((v, i) => v + a.dir[i]! * Math.max(0.05, grow))), L = Math.hypot(x1 - x0, y1 - y0) || 1, d = [(x1 - x0) / L, (y1 - y0) / L], h = Math.min(L * 0.6, 44 * u), b = [x1 - d[0]! * h, y1 - d[1]! * h]; g.strokeStyle = g.fillStyle = a.colour; g.lineWidth = 16 * u; g.beginPath(); g.moveTo(x0, y0); g.lineTo(b[0]!, b[1]!); g.stroke(); g.beginPath(); g.moveTo(x1, y1); g.lineTo(b[0]! - d[1]! * h * 0.7, b[1]! + d[0]! * h * 0.7); g.lineTo(b[0]! + d[1]! * h * 0.7, b[1]! - d[0]! * h * 0.7); g.fill();
      g.font = `700 ${46 * u}px -apple-system, system-ui, sans-serif`; g.fillStyle = INK; g.textAlign = 'center'; const flat = Math.abs(d[0]!) > Math.abs(d[1]!); g.fillText(a.label, flat ? (x0 + x1) / 2 : x0, flat ? Math.min(y0, y1) - 34 * u : Math.min(y0, y1) - 22 * u);
      if (this.sides[0]!.r.meta.type === 'standing') { const m = this.sides[0]!.r.meta, foot = [m.size[0] / 2, m.size[1] / 2, 0], lean = [m.size[0] / 2 + 0.14 * m.size[2], m.size[1] / 2, 1.02 * m.size[2]], [p, q] = [on(foot), on(lean)]; g.strokeStyle = INK; g.lineWidth = 4 * u; g.setLineDash([16 * u, 12 * u]); g.beginPath(); g.moveTo(...p); g.lineTo(...q); g.stroke(); g.setLineDash([]); }
    }
  }
  dispose(): void { for (const v of this.views) v.dispose(); for (const f of this.flows) f.dispose(); }
}
