// Saved runs as the window sees them (SPEC 10). A model is stored once under its hash and shared by every run of it.
import type { RunData, RunMeta } from '../analysis/run';
import { Context, findings, numbers } from '../analysis/catalogue';
import { type Files, loadRun, metaFile, pack, saveRun, unpack } from '../record/store';
import type { ImportedModel, Part } from '../import/types';
import { get, type Saved, set } from './store';

const io = (id: string): Files => ({ read: (n) => window.aero.runs.read(id, n), write: (n, d) => window.aero.runs.write(id, n, d) });
export const newId = (): string => `${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 7).padEnd(5, '0')}`;
export async function refresh(): Promise<void> {
  const runs = (await window.aero.runs.list()).flatMap((r) => ((r.meta as RunMeta)?.dims ? [r as Saved] : [])).sort((a, b) => b.meta.created.localeCompare(a.meta.created)); set({ runs, free: await window.aero.runs.free() });
}
const packModel = (m: ImportedModel): Uint8Array => pack(Object.fromEntries(m.parts.flatMap((p, i) => [[`p${i}`, p.positions], ...(p.index ? [[`i${i}`, p.index]] : [])])) as Record<string, Float32Array>, { ...m, parts: m.parts.map((p) => ({ name: p.name, points: p.points })) });
export function unpackModel(f: Uint8Array): ImportedModel { const { arrays, extra } = unpack(f), e = extra as Omit<ImportedModel, 'parts'> & { parts: Pick<Part, 'name' | 'points'>[] }; return { ...e, parts: e.parts.map((p, i) => ({ ...p, positions: arrays[`p${i}`] as Float32Array, index: (arrays[`i${i}`] as Uint32Array | undefined) ?? null })) }; }
const hashes = new WeakMap<ImportedModel, string>();
/** Stores the model if it is new, and returns its hash. */
export async function keepModel(m: ImportedModel): Promise<string> {
  const known = hashes.get(m); if (known) return known; const f = packModel(m), h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', f as Uint8Array<ArrayBuffer>))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
  if (!(await window.aero.runs.files(`model-${h}`)).length) await window.aero.runs.write(`model-${h}`, 'model.bin', f); hashes.set(m, h); return h;
}
export async function readModel(hash: string): Promise<ImportedModel> { const f = await window.aero.runs.read(`model-${hash}`, 'model.bin'); if (!f) throw new Error('The model saved with this run is missing.'); const m = unpackModel(f); hashes.set(m, hash); return m; }
export async function save(r: RunData, thumb: Uint8Array | null): Promise<void> { const f = io(r.meta.id), x = new Context(r); r.meta.numbers = numbers(x); if (thumb) await f.write('thumb.png', thumb); await f.write('findings.json', new TextEncoder().encode(JSON.stringify(findings(x)))); await saveRun(f, r); await refresh(); }
export const read = (id: string): Promise<RunData> => loadRun(io(id));
export const saveMeta = (m: RunMeta): Promise<void> => io(m.id).write('meta.json', metaFile(m));
export async function remove(id: string): Promise<void> {
  const h = get().runs.find((r) => r.id === id)?.meta.modelHash; await window.aero.runs.remove(id); await refresh();
  if (h && !get().runs.some((r) => r.meta.modelHash === h) && !(await sweepUses(h))) await window.aero.runs.remove(`model-${h}`);
}
/** Keeps every second snapshot. */
export async function thin(id: string): Promise<void> { const names = (await window.aero.runs.files(id)).map((f) => f.name).filter((n) => n.startsWith('snap-')).sort(); for (let i = 1; i < names.length; i += 2) await window.aero.runs.remove(id, names[i]!); const s = get().runs.find((r) => r.id === id); if (s) await saveMeta({ ...s.meta, snapshots: Math.ceil(names.length / 2), snapshotNote: 'Thinned by the user' }); await refresh(); }
async function sweepUses(hash: string): Promise<boolean> { for (const f of await window.aero.runs.files('sweeps')) { const d = await window.aero.runs.read('sweeps', f.name); if (d && new TextDecoder().decode(d).includes(hash)) return true; } return false; }
/** Everything that changes a result, as text. Two runs with the same key would give the same answer. */
export const settingsKey = (m: Pick<RunMeta, 'modelHash' | 'placement' | 'N' | 'Re' | 'airflow' | 'wind' | 'solver'>): string => { const p = m.placement; return JSON.stringify([m.modelHash, !!p.split, m.solver, m.N, m.Re.toPrecision(6), m.airflow, m.wind, p.type, p.unit, p.up, p.forward, !!p.flipForward, !!p.flipUp, p.yaw ?? 0, p.pitch ?? 0, p.roll ?? 0, p.ground, p.clearance ?? 0, p.hidden, p.wheels, !!p.spinWheels, p.seal ?? 1, p.axles ?? 0, p.spins ?? [], p.tilt?.degrees ? p.tilt : 0, p.noSeal]); };
