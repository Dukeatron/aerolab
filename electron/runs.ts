// Saved runs: one folder each in Application Support (SPEC 10). Names are checked, so a page can never reach outside.
import { execFile } from 'node:child_process';
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

const ID = /^[a-z0-9][a-z0-9-]{3,60}$/, NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,60}\.(json|bin|png)$/;
export class RunStore {
  private n = 0;
  constructor(private readonly root: string) {}
  private dir(id: string): string { if (!ID.test(id)) throw new Error('Bad run name'); return join(this.root, id); }
  private file(id: string, name: string): string { if (!NAME.test(name)) throw new Error('Bad file name'); return join(this.dir(id), name); }
  /** Removes folders of runs that ended before anything useful was saved. Call once at start-up. */
  async tidy(): Promise<void> { await mkdir(this.root, { recursive: true }); for (const id of await readdir(this.root)) if (/^\d{14}-[a-z0-9]{5}$/.test(id) && !(await readdir(this.dir(id))).includes('meta.json')) await rm(this.dir(id), { recursive: true, force: true }); }
  async list(): Promise<{ id: string; meta: unknown; bytes: number }[]> {
    await mkdir(this.root, { recursive: true }); const out: { id: string; meta: unknown; bytes: number }[] = [];
    for (const id of await readdir(this.root)) { if (!ID.test(id)) continue; try { const files = await readdir(this.dir(id)), sizes = await Promise.all(files.map((f) => stat(join(this.dir(id), f)))); out.push({ id, meta: JSON.parse(await readFile(this.file(id, 'meta.json'), 'utf8')), bytes: sizes.reduce((a, s) => a + s.size, 0) }); } catch { /* a folder without readable settings is not a run */ } }
    return out;
  }
  async write(id: string, name: string, data: Uint8Array): Promise<void> { const f = this.file(id, name); await mkdir(this.dir(id), { recursive: true }); const tmp = `${f}.${++this.n}.part`; await writeFile(tmp, data); await rename(tmp, f); }
  async read(id: string, name: string): Promise<Uint8Array | null> { try { return await readFile(this.file(id, name)); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null; throw e; } }
  async files(id: string): Promise<{ name: string; bytes: number }[]> { try { const d = this.dir(id); return await Promise.all((await readdir(d)).filter((f) => NAME.test(f)).map(async (name) => ({ name, bytes: (await stat(join(d, name))).size }))); } catch { return []; } }
  /** Deletes a whole run, or with `prefix` only its files starting with it (used to thin out snapshots). */
  async remove(id: string, prefix = ''): Promise<void> { const d = this.dir(id); if (!prefix) { await rm(d, { recursive: true, force: true }); return; } for (const f of await readdir(d)) if (NAME.test(f) && f.startsWith(prefix)) await rm(join(d, f)); }
  /** Copies the flow pictures to a folder. On the same disk macOS shares the space (`cp -c`), so gigabytes take no time and no room. */
  async copySnapshots(id: string, to: string): Promise<number> {
    const d = this.dir(id), all = await readdir(d).catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return [] as string[]; throw e; }), from = all.filter((f) => /^snap-\d{4}\.bin$/.test(f)).map((f) => join(d, f)); if (!from.length) return 0;
    const cloned = await new Promise<boolean>((ok) => { execFile('/bin/cp', ['-c', ...from, to], (e) => ok(!e)); });
    if (!cloned) for (const f of from) await copyFile(f, join(to, basename(f))); return from.length;
  }
  async free(): Promise<number> { await mkdir(this.root, { recursive: true }); const s = await statfs(this.root); return s.bavail * s.bsize; }
}
