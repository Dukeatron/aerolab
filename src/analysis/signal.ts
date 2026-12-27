// Signals over time (SPEC 7.5). `dt` is the time between values.
const tables = new Map<string, Float64Array>();
/** A table worked out once: thousands of transforms of a few lengths are needed after each run. */
const table = (kind: string, n: number, f: (i: number) => number): Float64Array => { const k = kind + n; let t = tables.get(k); if (!t) { t = Float64Array.from({ length: n }, (_, i) => f(i)); tables.set(k, t); } return t; };
/** In-place radix-2 FFT. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j]!, re[i]!]; [im[i], im[j]] = [im[j]!, im[i]!]; } }
  for (let len = 2; len <= n; len <<= 1) { const a = (-2 * Math.PI) / len, C = table('cos', len / 2, (k) => Math.cos(a * k)), S = table('sin', len / 2, (k) => Math.sin(a * k)); for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) { const c = C[k]!, s = S[k]!, p = i + k, q = p + len / 2, x = re[q]! * c - im[q]! * s, y = re[q]! * s + im[q]! * c; re[q] = re[p]! - x; im[q] = im[p]! - y; re[p]! += x; im[p]! += y; } }
}
const mean = (v: ArrayLike<number>): number => { let s = 0; for (let i = 0; i < v.length; i++) s += v[i]!; return s / v.length; };
export interface Spectrum { f: number[]; power: number[]; /** 95% limits. */ low: number[]; high: number[]; segments: number }
function segments(v: ArrayLike<number>, n: number): { re: Float64Array; im: Float64Array }[] {
  const out: { re: Float64Array; im: Float64Array }[] = [], hann = table('hann', n, (i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)); for (let at = 0; at + n <= v.length; at += n >> 1) { const re = new Float64Array(n), im = new Float64Array(n); let m = 0; for (let i = 0; i < n; i++) m += v[at + i]!; m /= n; for (let i = 0; i < n; i++) re[i] = (v[at + i]! - m) * hann[i]!; fft(re, im); out.push({ re, im }); } return out;
}
const lengthFor = (n: number): number => Math.max(8, 2 ** Math.floor(Math.log2(Math.max(8, n / 2.5))));
/** Welch's method: Hann windows, half overlap. Power density, so its integral over f is the variance. */
export function spectrum(v: ArrayLike<number>, dt: number, n = lengthFor(v.length)): Spectrum {
  const seg = segments(v, n), k = (2 * dt) / (n * 0.375), f: number[] = [], power: number[] = []; for (let i = 1; i < n / 2; i++) { f.push(i / (n * dt)); power.push((seg.reduce((a, s) => a + s.re[i]! ** 2 + s.im[i]! ** 2, 0) / Math.max(1, seg.length)) * k); }
  const dof = Math.max(2, 2 * seg.length * 0.95), q = (z: number) => dof * (1 - 2 / (9 * dof) + z * Math.sqrt(2 / (9 * dof))) ** 3; // Wilson-Hilferty chi-square limits
  return { f, power, low: power.map((p) => (p * dof) / q(1.96)), high: power.map((p) => (p * dof) / Math.max(1e-3, q(-1.96))), segments: seg.length };
}
/** Strongest frequency, refined between bins. Null when no peak stands clear of the rest. */
export function dominant(s: Spectrum): { f: number; share: number } | null {
  if (s.f.length < 4) return null; const total = s.power.reduce((a, b) => a + b, 0); if (!(total > 0)) return null; let i = 0; s.power.forEach((p, j) => { if (p > s.power[i]!) i = j; });
  const df = s.f[1]! - s.f[0]!, l = s.power[i - 1] ?? 0, r = s.power[i + 1] ?? 0, c = s.power[i]!, off = l + r > 0 && 2 * c - l - r > 0 ? (0.5 * (r - l)) / (2 * c - l - r) : 0, share = (l + c + r) / total; return share < 0.2 ? null : { f: s.f[i]! + off * df, share };
}
export function spectrogram(v: ArrayLike<number>, dt: number, n = Math.max(16, lengthFor(v.length) >> 1)): { t: number[]; f: number[]; power: number[][] } {
  const seg = segments(v, n), f = Array.from({ length: n / 2 - 1 }, (_, i) => (i + 1) / (n * dt)); return { t: seg.map((_, i) => (i * (n / 2) + n / 2) * dt), f, power: seg.map((s) => f.map((_, i) => s.re[i + 1]! ** 2 + s.im[i + 1]! ** 2)) };
}
export function correlation(a: ArrayLike<number>, b: ArrayLike<number>): number { const x = mean(a), y = mean(b); let p = 0, q = 0, r = 0; for (let i = 0; i < a.length; i++) { const u = a[i]! - x, w = b[i]! - y; p += u * w; q += u * u; r += w * w; } return q && r ? p / Math.sqrt(q * r) : 0; }
export function coherence(a: ArrayLike<number>, b: ArrayLike<number>, dt: number): { f: number[]; value: number[] } {
  const n = lengthFor(a.length) >> 1, A = segments(a, n), B = segments(b, n), f: number[] = [], value: number[] = [];
  for (let i = 1; i < n / 2; i++) { let x = 0, y = 0, p = 0, q = 0; A.forEach((s, j) => { const t = B[j]!; x += s.re[i]! * t.re[i]! + s.im[i]! * t.im[i]!; y += s.im[i]! * t.re[i]! - s.re[i]! * t.im[i]!; p += s.re[i]! ** 2 + s.im[i]! ** 2; q += t.re[i]! ** 2 + t.im[i]! ** 2; }); f.push(i / (n * dt)); value.push(p && q ? (x * x + y * y) / (p * q) : 0); } return { f, value };
}
/** Averages a signal over the cycle of frequency f. */
export function phaseAverage(v: ArrayLike<number>, dt: number, f: number, bins = 24): { phase: number[]; value: number[] } {
  const s = new Array<number>(bins).fill(0), n = new Array<number>(bins).fill(0); for (let i = 0; i < v.length; i++) { const b = Math.floor(((i * dt * f) % 1) * bins); s[b]! += v[i]!; n[b]!++; } return { phase: s.map((_, i) => ((i + 0.5) / bins) * 360), value: s.map((x, i) => (n[i] ? x / n[i]! : NaN)) };
}
export interface Mode { energy: number; amplitude: number[]; shape: Float32Array; f: number | null }
/** Snapshot POD: the patterns that carry most of the unsteady energy. */
export function pod(rows: Float32Array[], dt: number, keep = 4): Mode[] {
  const n = rows.length; if (n < 4) return []; const w = rows[0]!.length, avg = new Float64Array(w); for (const r of rows) for (let i = 0; i < w; i++) avg[i]! += r[i]! / n;
  const M = Array.from({ length: n }, () => new Float64Array(n)); for (let i = 0; i < n; i++) for (let j = i; j < n; j++) { let s = 0; const a = rows[i]!, b = rows[j]!; for (let k = 0; k < w; k++) s += (a[k]! - avg[k]!) * (b[k]! - avg[k]!); M[i]![j] = M[j]![i] = s / n; }
  const total = M.reduce((a, r, i) => a + r[i]!, 0), out: Mode[] = []; if (!(total > 0)) return [];
  for (let m = 0; m < Math.min(keep, n - 1); m++) { // power iteration with deflation
    let v = Float64Array.from({ length: n }, (_, i) => Math.sin(i * (m + 1) * 1.7 + 0.3)), lam = 0; for (let it = 0; it < 300; it++) { const u = new Float64Array(n); for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) u[i]! += M[i]![j]! * v[j]!; const l = Math.hypot(...u); if (!(l > 0)) break; const next = u.map((x) => x / l), d = Math.abs(l - lam); lam = l; v = next; if (d < 1e-10 * total) break; }
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) M[i]![j]! -= lam * v[i]! * v[j]!;
    const amp = Array.from(v, (x) => x * Math.sqrt(n * lam)), shape = new Float32Array(w), k = 1 / Math.sqrt(n * Math.max(lam, 1e-30)); rows.forEach((r, i) => { const c = v[i]! * k; for (let j = 0; j < w; j++) shape[j]! += c * (r[j]! - avg[j]!); });
    out.push({ energy: lam / total, amplitude: amp, shape, f: n >= 16 ? dominant(spectrum(amp, dt))?.f ?? null : null });
  } return out;
}
/** Curle's estimate for a compact body: sound pressure level in dB at distance R, from how fast the force changes (N/s). */
export function noise(force: ArrayLike<number>, dt: number, R = 10, c = 340.3): number { let s = 0, n = 0; for (let i = 1; i + 1 < force.length; i++) { s += ((force[i + 1]! - force[i - 1]!) / (2 * dt)) ** 2; n++; } return 20 * Math.log10(Math.max(1e-12, Math.sqrt(s / Math.max(1, n)) / (4 * Math.PI * c * R * Math.sqrt(3))) / 2e-5); }
