import { readdir, readFile, stat } from 'node:fs/promises';
import { totalmem } from 'node:os';
import { basename, join, relative } from 'node:path';
import { app, utilityProcess } from 'electron';
import type { ImportReply, ImportRequest } from './import-helper';

const TIMEOUT = 180_000;
/** Largest share of this Mac's memory the helper may hold. The heap limit alone does not cover file contents or WASM memory. */
const MEMORY = 0.6;

/** A file, or everything in a folder, keyed by name. */
export async function readFiles(path: string): Promise<[string, Uint8Array][]> {
  const s = await stat(path);
  if (!s.isDirectory()) return [[path.split('/').pop()!, await readFile(path)]];
  const out: [string, Uint8Array][] = []; let bytes = 0;
  for (const e of await readdir(path, { recursive: true, withFileTypes: true })) {
    if (!e.isFile() || e.name.startsWith('.')) continue;
    const p = join(e.parentPath, e.name); bytes += (await stat(p)).size;
    if (bytes > 4 * 2 ** 30 || out.length >= 5000) break;
    out.push([relative(path, p), await readFile(p)]);
  }
  return out;
}

/** Everything the user dropped. Folders dropped together keep apart, so equal file names in them do not collide. */
export async function readAll(paths: string[]): Promise<[string, Uint8Array][]> {
  const out = new Map<string, Uint8Array>();
  for (const path of paths) {
    const files = await readFiles(path), folder = paths.length > 1 && (await stat(path)).isDirectory() ? `${basename(path)}/` : ''; let to = folder;
    for (let i = 2; files.some(([n]) => out.has(to + n)); i++) to = `${i}/${folder}`; for (const [n, b] of files) out.set(to + n, b);
  }
  return [...out];
}

export function importFiles(request: ImportRequest, timeout = TIMEOUT, most = totalmem() * MEMORY): Promise<ImportReply> {
  const limit = Math.floor(Math.min(8192, (totalmem() / 2 ** 20) * 0.4));
  return new Promise((done) => {
    const child = utilityProcess.fork(join(__dirname, 'import-helper.cjs'), [], { serviceName: 'AeroLab Import', execArgv: [`--max-old-space-size=${limit}`], stdio: 'ignore' });
    let settled = false;
    const finish = (r: ImportReply) => { if (settled) return; settled = true; clearTimeout(timer); clearInterval(watch); child.kill(); done(r); };
    const timer = setTimeout(() => finish({ ok: false, reason: 'damaged', message: 'This file took too long to open.', fix: 'Export a simpler version, or save it as STL or GLB.' }), timeout);
    const watch = setInterval(() => {
      const held = app.getAppMetrics().find((m) => m.pid === child.pid)?.memory.workingSetSize ?? 0; // in KB
      if (held * 1024 > most) finish({ ok: false, reason: 'damaged', message: 'This file needs more memory than this Mac can spare.', fix: 'Export a simpler version, or split the model into smaller files.' });
    }, 250);
    child.once('message', finish);
    child.once('exit', () => finish({ ok: false, reason: 'damaged', message: 'This file made the reader stop, so its shape could not be read.', fix: 'Export it again, if possible as STL, GLB or STEP.' }));
    child.postMessage(request);
  });
}
