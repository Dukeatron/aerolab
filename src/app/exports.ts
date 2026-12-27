// Everything that leaves the app: pictures, films, tables, reports, project files and the full data folder.
import { zip, type AsyncZippable } from 'fflate';
import { BufferTarget, CanvasSource, Mp4OutputFormat, Output } from 'mediabunny';
import { CATALOGUE, fieldScale, numbers } from '../analysis/catalogue';
import { referenceError } from '../analysis/reference';
import { SURFACES, surfaceField } from '../analysis/surface';
import { SHOW } from '../geometry/display';
import { everything, onMesh, provenance, SIMPLER } from '../export/folder';
import { glb, json, vtp } from '../export/formats';
import { report } from '../export/report';
import { rgb, stops } from '../render/theme';
import type { View } from '../render/view';
import { current, openRun, shapeOnScreen, theView } from './engine';
import { badge } from './Explorer';
import { newId, refresh } from './library';
import { contextOf, rangeOf } from './paint';
import { get, set } from './store';
import type { Unzipped } from './geometry.worker';
import { ask } from './worker';

const save = (name: string, d: Uint8Array): Promise<boolean> => window.aero.saveFile(name, d), title = (): string => get().name || 'AeroLab';
const run = () => { const r = current(); if (!r) throw new Error('There is no finished run on screen.'); return contextOf(r, get().kmh); };
const progress = (busy: string): void => set({ busy });
async function step<T>(what: string, work: () => Promise<T>): Promise<T | null> { progress(what); try { return await work(); } catch (e) { set({ error: { message: 'The export did not finish.', fix: e instanceof Error ? e.message : String(e) } }); return null; } finally { progress(''); } }

/** Draws the current view at any size, up to 8K. */
export async function picture(v: View, w: number, h: number, type = 'image/png'): Promise<Blob> { v.fixed = [w, h]; try { v.draw(get().look, false); const b = await new Promise<Blob | null>((ok) => v.canvas.toBlob(ok, type, 0.9)); if (!b) throw new Error('This picture is too large for this Mac.'); return b; } finally { v.fixed = null; } }
export const exportPicture = (w: number, h: number) => step('Drawing the picture', async () => { const v = theView(); if (v) await save(`${title()}.png`, new Uint8Array(await (await picture(v, w, h)).arrayBuffer())); });
/** Films anything drawn by `frame`, in step with film time instead of real time. */
export async function film(canvas: HTMLCanvasElement | OffscreenCanvas, seconds: number, frame: (t: number) => void, fps = 30, tell: (share: number) => void = () => undefined): Promise<Uint8Array> {
  const target = new BufferTarget(), out = new Output({ format: new Mp4OutputFormat(), target }), src = new CanvasSource(canvas, { codec: 'avc', bitrate: canvas.width * canvas.height * 6 }), n = Math.round(seconds * fps); out.addVideoTrack(src, { frameRate: fps });
  frame(0); await out.start(); for (let i = 0; i < n; i++) { frame(i / fps); await src.add(i / fps, 1 / fps); if (i % 10 === 0) tell(i / n); } await out.finalize(); return new Uint8Array(target.buffer!);
}
export const exportFilm = (w: number, h: number, seconds = 10) => step('Filming the view', async () => { const v = theView(); if (!v) return; v.fixed = [w, h]; try { await save(`${title()}.mp4`, await film(v.canvas, seconds, () => v.draw(get().look, false), 30, (s) => progress(`Filming the view, ${Math.round(s * 100)}%`))); } finally { v.fixed = null; } });
export const exportJson = () => step('Writing the file', async () => { const x = run(), n = numbers(x); await save(`${title()}.json`, json({ notes: provenance(x.r.meta, badge()), trust: badge(), settings: x.r.meta, quantities: Object.entries(n).map(([id, [value, error]]) => { const e = CATALOGUE.find((q) => q.id === id)!; return { id, name: e.name, value, plus_minus: error, unit: e.unit, class: e.cls, definition: e.plain, formula: e.formula }; }) })); });
export const exportSurface = (kind: 'glb' | 'vtp', id: string) => step('Writing the surface', async () => {
  const x = run(), s = shapeOnScreen()!, d = SURFACES.find((q) => q.id === id)!, v = surfaceField(id, x.r), k = fieldScale(d.unit, x), on = onMesh(x, v, s.positions); if (kind === 'vtp') { await save(`${title()}.vtp`, vtp(s.positions, s.index, [{ name: d.name.replace(/\W+/g, '_'), data: on.map((q) => q * k) }])); return; }
  const [lo, hi] = rangeOf(v, d.signed), ramp = stops(d.signed ? 'pressure' : 'speed', false).map(rgb), c = new Uint8Array(on.length * 4), linear = (q: number) => (q <= 0.04045 ? q / 12.92 : ((q + 0.055) / 1.055) ** 2.4); on.forEach((q, i) => { const t = Math.max(0, Math.min(3.999, ((q - lo) / (hi - lo)) * 4)), j = Math.floor(t); for (let a = 0; a < 3; a++) c[4 * i + a] = Math.round(255 * linear(ramp[j]![a]! + (ramp[j + 1]![a]! - ramp[j]![a]!) * (t - j))); c[4 * i + 3] = 255; });
  await save(`${title()}.glb`, glb(s.positions, s.index, c, { field: d.name, unit: d.unit === 'q' ? 'Pa' : d.unit === 'V' ? 'km/h' : '', low: lo * k, high: hi * k, class: d.cls, notes: [...provenance(x.r.meta, badge()), ...(s.triangles > SHOW ? [SIMPLER] : [])] }));
});
export const exportReport = () => step('Writing the report', async () => { const x = run(), v = theView(), b = v && await picture(v, 1600, 900, 'image/jpeg'), url = b && await new Promise<string>((ok) => { const f = new FileReader(); f.onload = () => ok(f.result as string); f.readAsDataURL(b); }), ref = referenceError(x.r.meta.N, get().checks); await save(`${title()} report.html`, new TextEncoder().encode(report(x, badge(), get().report, url || null, x.r.meta.type === 'vehicle' ? `On the closest grid checked, the reference car reads ${ref.percent}% too high in Live mode.` : 'No reference shape resembles this object, so its error is unknown.'))); });
/** Writes every quantity and raw field into a new folder. */
export const exportAll = () => step('Exporting all data', async () => {
  const x = run(), s = shapeOnScreen()!, to = await window.aero.exportFolder(`${title()} data`); if (!to) return; let n = 0; for (const [name, data] of everything(x, badge(), { positions: s.positions, index: s.index, simpler: s.triangles > SHOW })) { await window.aero.exportFile(to.token, name, data); progress(`Exporting all data, ${++n} files`); }
  for (const f of (await window.aero.runs.files(x.r.meta.id)).filter((q) => q.name.startsWith('snap-'))) { const d = await window.aero.runs.read(x.r.meta.id, f.name); if (d) { await window.aero.exportFile(to.token, f.name, d); progress(`Exporting all data, ${++n} files`); } } set({ notice: `${n} files were written to ${to.path}` });
});
/** One file that reopens the run on any Mac. Snapshots are left out when they would make it unwieldy. */
export const exportProject = () => step('Packing the project', async () => {
  const m = run().r.meta, all = await window.aero.runs.files(m.id), heavy = all.reduce((a, f) => a + f.bytes, 0) > 1.2e9, files: AsyncZippable = {}; for (const f of all) { if (heavy && f.name.startsWith('snap-')) continue; const d = await window.aero.runs.read(m.id, f.name); if (d) files[f.name] = [d, { level: f.name.startsWith('snap-') ? 0 : 1 }]; } const model = await window.aero.runs.read(`model-${m.modelHash}`, 'model.bin'); if (model) files['model.bin'] = [model, { level: 1 }];
  const out = await new Promise<Uint8Array>((ok, bad) => zip(files, (e, d) => (e ? bad(e) : ok(d)))); if (await save(`${title()}.aerolab`, out) && heavy) set({ notice: 'The snapshots over time were left out to keep the file small. All averages and histories are in it.' });
});
/** Opens a project file: unpacked in the worker with fixed names only, then stored as a new run. */
export const openProject = (path: string) => step('Opening the project', async () => {
  const d = await window.aero.readProject(path); if (!d) throw new Error('This project file could not be read.'); const { files } = await ask<Unzipped>({ kind: 'unzip', file: d }, [d.buffer as ArrayBuffer]); if (!files['meta.json'] || !files['model.bin']) throw new Error('This is not a complete AeroLab project.');
  const m = JSON.parse(new TextDecoder().decode(files['meta.json'])) as { id: string; modelHash: string; status: string }; const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', files['model.bin'] as Uint8Array<ArrayBuffer>))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32); if (h !== m.modelHash) throw new Error('The model in this project does not match its results.');
  const id = get().runs.some((r) => r.id === m.id) || !/^\d{14}-[a-z0-9]{5}$/.test(m.id) ? newId() : m.id; m.id = id; await window.aero.runs.write(`model-${h}`, 'model.bin', files['model.bin']); for (const [n, f] of Object.entries(files)) if (n !== 'model.bin' && n !== 'meta.json') await window.aero.runs.write(id, n, f); await window.aero.runs.write(id, 'meta.json', new TextEncoder().encode(JSON.stringify(m))); await refresh(); progress(''); await openRun(id);
});
