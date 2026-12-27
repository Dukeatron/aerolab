import { expect, test } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { zipSync } from 'fflate';
import { drop, modelFile, open, type Session } from './app';

let s: Session;
test.beforeAll(async () => { s = await open(); await s.page.evaluate(() => { let n = 0; addEventListener('click', () => { document.body.dataset.clicks = String(++n); }, true); }); });
test.afterAll(async () => { await s?.app.close(); });
const phase = (p: string) => s.page.locator(`[data-phase=${p}]`), clicks = async () => Number(await s.page.evaluate(() => document.body.dataset.clicks ?? 0));

for (const [name, type] of [['Wing', 'flying'], ['Tower', 'standing'], ['Ball', 'flying'], ['Shape', 'free'], ['Car', 'vehicle']] as const) test(`${name}: from a dropped file to moving air in 3 clicks or fewer`, async () => {
  const before = await clicks(); await drop(s.page, modelFile(s.dir, name));
  await expect(phase('ready')).toBeVisible({ timeout: 20_000 }); await expect(s.page.locator('.top span')).toHaveText(name.toLowerCase());
  const found = await s.page.locator('#type').inputValue(); console.log(`[measured] ${name} recognised as ${found}`); expect(found).toBe(type);
  await expect(s.page.getByTestId('run')).toBeEnabled({ timeout: 20_000 }); await s.page.getByTestId('run').click();
  await expect(phase('running')).toBeVisible({ timeout: 20_000 }); await expect(s.page.getByTestId('cd')).toBeVisible({ timeout: 10_000 });
  const used = await clicks() - before; console.log(`[measured] ${name}: ${used} click`); expect(used).toBeLessThanOrEqual(3);
  if (name !== 'Car') await s.page.getByRole('button', { name: 'Stop' }).click();
});

test('keeps 30 fps or better while solving at Standard, in both views', async () => {
  await expect(s.page.locator('#grid')).toHaveValue('Standard');
  for (const v of ['Air', 'Slice']) {
    await s.page.getByRole('button', { name: v, exact: true }).click(); await s.page.waitForTimeout(500);
    const gaps = await s.page.evaluate(() => new Promise<number[]>((ok) => { const g: number[] = []; let last = performance.now(); const t0 = last; const f = (): void => { const n = performance.now(); g.push(n - last); last = n; if (n - t0 < 6000) requestAnimationFrame(f); else ok(g); }; requestAnimationFrame(f); }));
    const fps = (1000 * gaps.length) / gaps.reduce((a, b) => a + b, 0), slow = [...gaps].sort((a, b) => b - a)[Math.floor(gaps.length / 100)]!;
    console.log(`[measured] ${v}: ${fps.toFixed(0)} fps, slowest 1% of frames ${slow.toFixed(0)} ms`); expect(fps).toBeGreaterThanOrEqual(30); expect(slow).toBeLessThan(1000 / 30 + 5);
  }
  await expect(phase('running')).toBeVisible();
});

test('pauses, resumes and stops', async () => {
  const at = () => s.page.getByTestId('progress').evaluate((p: HTMLProgressElement) => p.value);
  await s.page.getByLabel('3D view').click(); await s.page.keyboard.press('Space'); await expect(phase('paused')).toBeVisible(); await s.page.waitForTimeout(400);
  const a = await at(); await s.page.waitForTimeout(700); expect(await at()).toBe(a);
  await s.page.keyboard.press('Space'); await expect.poll(at).toBeGreaterThan(a); await s.page.getByRole('button', { name: 'Stop' }).click(); await expect(phase('finished')).toBeVisible();
});

test('marks results from previous settings', async () => {
  await expect(s.page.getByTestId('badge')).not.toHaveText('From previous settings');
  await s.page.locator('#grid').selectOption('Preview'); await expect(s.page.getByTestId('badge')).toHaveText('From previous settings');
  await s.page.locator('#grid').selectOption('Standard'); await expect(s.page.getByTestId('badge')).not.toHaveText('From previous settings');
  await s.page.locator('#angle').fill('5'); await s.page.locator('#angle').press('Enter'); await expect(s.page.getByTestId('badge')).toHaveText('From previous settings');
});

test('opens a dropped ZIP that has the model in a ZIP inside it', async () => {
  const f = join(s.dir, 'download.zip'); writeFileSync(f, zipSync({ 'source/car.zip': zipSync({ 'car.obj': new Uint8Array(readFileSync(modelFile(s.dir, 'Car'))) }) })); await drop(s.page, f);
  await expect(s.page.locator('.top span')).toHaveText('download', { timeout: 20_000 }); await expect(phase('ready')).toBeVisible(); await expect(s.page.locator('#type')).toHaveValue('vehicle');
  await drop(s.page, modelFile(s.dir, 'Car')); await expect(s.page.locator('.top span')).toHaveText('car', { timeout: 20_000 });
});

test('explains a file it cannot open and keeps the current model', async () => {
  const bad = join(s.dir, 'broken.glb'); writeFileSync(bad, 'glTF nonsense'); await drop(s.page, bad);
  await expect(s.page.getByTestId('error')).toBeVisible({ timeout: 20_000 }); console.log(`[measured] corrupt file: ${await s.page.getByTestId('error').innerText()}`);
  await expect(s.page.locator('.top span')).toHaveText('car'); await expect(phase('ready')).toBeVisible();
});

test('gives the 3D view at least 65% of the window width and logs no problems', async () => {
  const share = await s.page.evaluate(() => document.querySelector('canvas')!.clientWidth / innerWidth); console.log(`[measured] view takes ${(share * 100).toFixed(0)}% of the width`); expect(share).toBeGreaterThanOrEqual(0.65);
  expect(s.problems).toEqual([]);
});

test('says so when there is no usable graphics processor', async () => {
  const n = await open(['--disable-gpu']);
  try { await expect(n.page.getByTestId('no-gpu')).toBeVisible({ timeout: 20_000 }); console.log(`[measured] no GPU: ${(await n.page.getByTestId('no-gpu').innerText()).replace(/\n+/g, ' ')}`); await expect(n.page.getByRole('button', { name: 'Car' })).toBeDisabled(); } finally { await n.app.close(); }
});
