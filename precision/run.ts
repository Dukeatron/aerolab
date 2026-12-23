// Finds OpenFOAM and runs a case. Every tool is started with a list of arguments, never through a shell string built from names.
import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { type Case, STEPS } from './case';

export const INSTALL = 'brew install gerlero/openfoam/openfoam';
export interface Found { launcher: string; version: string }
/** Looks where the Mac package puts its launcher. Never installs anything. */
export async function detect(): Promise<Found | null> {
  const apps = (await readdir('/Applications').catch(() => [])).filter((f) => /^OpenFOAM(-v\d+)?\.app$/.test(f)).sort().reverse(), tries = [...apps.map((a) => `/Applications/${a}/Contents/Resources/etc/openfoam`), '/opt/homebrew/bin/openfoam'];
  for (const launcher of tries) { if (!existsSync(launcher)) continue; const out = await new Promise<string>((ok) => { const p = spawn(launcher, ['-c', 'echo version=$WM_PROJECT_VERSION'], { stdio: ['ignore', 'pipe', 'ignore'] }); let s = ''; p.stdout.on('data', (d) => { s += d; }); p.on('error', () => ok('')); p.on('close', () => ok(s)); const t = setTimeout(() => p.kill(), 60_000); p.on('close', () => clearTimeout(t)); }), v = /version=v?(\d{4})/.exec(out)?.[1]; if (v && Number(v) >= 2606) return { launcher, version: `v${v}` }; }
  return null;
}
export class StepFailed extends Error { constructor(readonly step: string, readonly said: string, message: string) { super(message); } }
export interface Going { cells?: number; iteration?: number; line?: string }
export class PrecisionRun {
  private child: ChildProcess | null = null; private stopped = false;
  constructor(private readonly of: Found, readonly dir: string, private readonly procs: number) { if (/\s/.test(dir)) throw new Error('OpenFOAM cannot work in a folder with spaces in its path'); }
  async write(c: Case): Promise<void> { await rm(this.dir, { recursive: true, force: true }); for (const [f, text] of Object.entries(c.files)) { const p = join(this.dir, f); await mkdir(dirname(p), { recursive: true }); await writeFile(p, text); } }
  /** Runs one step, keeping its whole output in a log file. */
  async step(id: string, tell: (g: Going) => void = () => undefined): Promise<string> {
    if (this.stopped) throw new StepFailed(id, '', 'Stopped'); const s = STEPS.find((q) => q.id === id)!, args = s.mpi ? ['mpirun', '-np', String(this.procs), '--oversubscribe', '--mca', 'btl', 'self,sm', ...s.args] : s.args;
    if (id === 'start') for (let i = 0; i < this.procs; i++) await cp(join(this.dir, '0'), join(this.dir, `processor${i}`, '0'), { recursive: true });
    let all = '', rest = ''; const code = await new Promise<number>((ok, bad) => { const p = spawn(this.of.launcher, args, { cwd: this.dir, stdio: ['ignore', 'pipe', 'pipe'], detached: true, env: { ...process.env, TMPDIR: '/tmp', FOAM_SIGFPE: 'true' } }); this.child = p; const take = (d: Buffer): void => { const t = d.toString(); all += t; if (all.length > 4e6) all = all.slice(-3e6); const l = (rest + t).split('\n'); rest = l.pop()!; for (const line of l) { const m = /^Time = (\d+)/.exec(line); if (m) tell({ iteration: Number(m[1]) }); const c = /^\s+cells:\s+(\d+)/.exec(line); if (c) tell({ cells: Number(c[1]) }); } }; p.stdout!.on('data', take); p.stderr!.on('data', take); p.on('error', bad); p.on('close', (c) => ok(c ?? 1)); });
    this.child = null; await writeFile(join(this.dir, `log.${id}`), all); if (this.stopped) throw new StepFailed(id, '', 'Stopped'); if (code !== 0 || /FOAM FATAL/.test(all)) throw new StepFailed(id, all.split('\n').filter((l) => l.trim()).slice(-25).join('\n'), `${s.say} failed`); return all;
  }
  /** Stops the tool that is running, and the processes it started. */
  stop(): void { this.stopped = true; if (this.child?.pid) try { process.kill(-this.child.pid, 'SIGTERM'); } catch { /* already gone */ } }
}
/** Rows of numbers from a results file; brackets and comments removed. */
export const rows = (text: string): number[][] => text.split('\n').filter((l) => l.trim() && !l.startsWith('#')).map((l) => l.replace(/[()]/g, ' ').trim().split(/\s+/).map(Number));
export const readRows = async (f: string): Promise<number[][]> => rows(await readFile(f, 'utf8'));
