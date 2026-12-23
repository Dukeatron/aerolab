import { _electron, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type SampleName, SAMPLES } from '../../src/app/samples';

export interface Session { app: ElectronApplication; page: Page; dir: string; problems: string[] }
/** Tests the packaged app instead when AEROLAB_APP names its executable. */
export async function open(args: string[] = [], again?: string): Promise<Session> {
  const dir = again ?? mkdtempSync(join(tmpdir(), 'aerolab-ui-')), built = process.env.AEROLAB_APP, app = await _electron.launch({ ...(built ? { executablePath: built, args } : { args: ['.', ...args] }), env: { ...process.env, AEROLAB_DATA: join(dir, 'data') } as Record<string, string> });
  const page = await app.firstWindow(), problems: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text()); }); page.on('pageerror', (e) => problems.push(e.message));
  return { app, page, dir, problems };
}
/** A sample written as an OBJ file, z up, in metres. */
export function modelFile(dir: string, name: SampleName | 'Shape'): string {
  let text = '', base = 1;
  for (const p of SAMPLES[name === 'Shape' ? 'Ball' : name]().parts) {
    text += `o ${name === 'Shape' ? 'Object' : p.name.replace(/ /g, '_')}\n`; // Shape: nothing in the names gives its type away
    for (let i = 0; i < p.positions.length; i += 3) text += `v ${p.positions[i]} ${p.positions[i + 1]} ${p.positions[i + 2]}\n`;
    const n = p.positions.length / 3, idx = p.index ?? Uint32Array.from({ length: n }, (_, i) => i); for (let i = 0; i < idx.length; i += 3) text += `f ${idx[i]! + base} ${idx[i + 1]! + base} ${idx[i + 2]! + base}\n`; base += n;
  }
  const f = join(dir, `${name.toLowerCase()}.obj`); writeFileSync(f, text); return f;
}
/** Drops a real file from disk on the window. */
export async function drop(page: Page, path: string): Promise<void> {
  await page.evaluate(() => { const i = document.createElement('input'); i.type = 'file'; i.id = 'drop-source'; i.hidden = true; document.body.append(i); });
  await page.setInputFiles('#drop-source', path);
  await page.evaluate(() => { const i = document.querySelector<HTMLInputElement>('#drop-source')!, d = new DataTransfer(); d.items.add(i.files![0]!); i.remove(); document.querySelector('.app')!.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: d })); });
}
