// Whether a Precision run may carry the Checked badge (SPEC 11).
export interface Verdict { ok: boolean; reasons: string[]; cd: number; drift: number; yPlus: number }
/** What checkMesh says: errors that make the grid unusable, and its size. */
export function meshReport(log: string): { ok: boolean; cells: number; faults: string[] } { return { ok: /Mesh OK\./.test(log) || !/\*\*\*/.test(log), cells: Number(/^\s+cells:\s+(\d+)/m.exec(log)?.[1] ?? 0), faults: [...log.matchAll(/^\s*\*\*\*(.*)$/gm)].map((m) => m[1]!.trim()) }; }
/** Mean over the last 500 iterations, and how far its 100-iteration means wander, as a share. */
export function steady(cd: number[]): { mean: number; drift: number } { const l = cd.slice(-500), n = Math.floor(l.length / 5), m = Array.from({ length: 5 }, (_, i) => l.slice(i * n, (i + 1) * n).reduce((a, b) => a + b, 0) / n), mean = l.reduce((a, b) => a + b, 0) / l.length; return { mean, drift: cd.length < 500 ? Infinity : (Math.max(...m) - Math.min(...m)) / Math.abs(mean) }; }
/** Faults of a few faces do not spoil a run; negative volumes or open cells do. */
const FATAL = /negative|zero|open|pyramid|wrong oriented|unused|disconnected|incorrectly/i;
export function judge(mesh: ReturnType<typeof meshReport>, cd: number[], yPlus: number, gate: boolean): Verdict {
  const s = steady(cd), r: string[] = [], bad = mesh.faults.filter((f) => FATAL.test(f)); if (bad.length) r.push(`The grid has faults: ${bad[0]}`); if (!(yPlus >= 30 && yPlus <= 300)) r.push(`The first cells sit at y+ ${yPlus.toFixed(0)}, outside 30 to 300`); if (!(s.drift <= 0.01)) r.push(Number.isFinite(s.drift) ? `Drag still moves by ${(s.drift * 100).toFixed(1)}%` : 'Fewer than 500 iterations'); if (!gate) r.push('The reference car has not passed on this Mac with this grid recipe'); return { ok: !r.length, reasons: r, cd: s.mean, drift: s.drift, yPlus };
}
