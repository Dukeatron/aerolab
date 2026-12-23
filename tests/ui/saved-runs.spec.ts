import { expect, test } from '@playwright/test';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { drop, modelFile, open, type Session } from './app';

test.describe.configure({ mode: 'serial' });
let s: Session; const phase = (p: string) => s.page.locator(`[data-phase=${p}]`), shot = process.env.AEROLAB_SHOTS;
test.beforeAll(async () => { s = await open(); }); test.afterAll(async () => { await s?.app.close(); });

test('records, saves and reopens a run with the same numbers', async () => {
  test.setTimeout(120_000); await drop(s.page, modelFile(s.dir, 'Car')); await expect(phase('ready')).toBeVisible({ timeout: 20_000 }); await s.page.locator('#grid').selectOption('Preview');
  await expect(s.page.getByTestId('run')).toBeEnabled({ timeout: 20_000 }); await s.page.getByTestId('run').click(); await expect(phase('running')).toBeVisible({ timeout: 20_000 });
  for (const [i, n] of ['Air', 'Slice', 'Surface', 'Vortices', 'Wake'].entries()) { await s.page.keyboard.press(String(i + 1)); await expect(s.page.getByRole('button', { name: n, exact: true })).toHaveAttribute('aria-pressed', 'true'); await s.page.waitForTimeout(300); }
  await expect(phase('finished')).toBeVisible({ timeout: 90_000 }); expect(await s.page.getByTestId('error').count()).toBe(0);
  const cd = await s.page.getByTestId('cd').innerText(), extra = await s.page.getByTestId('extra').innerText(); console.log(`[measured] Cd ${cd}; ${extra.replace(/\n+/g, ' ')}`);
  if (shot) for (const [i, n] of ['air', 'slice', 'surface', 'vortices', 'wake'].entries()) { await s.page.keyboard.press(String(i + 1)); await s.page.getByRole('button', { name: 'Average' }).click(); await s.page.waitForTimeout(900); await s.page.screenshot({ path: `${shot}/live-${n}.png` }); }
  const dir = join(s.dir, 'data', 'Runs'), id = readdirSync(dir).find((f) => /^\d{14}/.test(f))!, files = readdirSync(join(dir, id)); console.log(`[measured] saved ${files.length} files, ${(files.reduce((a, f) => a + statSync(join(dir, id, f)).size, 0) / 1e6).toFixed(0)} MB`);
  for (const f of ['meta.json', 'history.bin', 'surface.bin', 'half.bin', 'near.bin', 'taps.bin', 'findings.json', 'thumb.png']) expect(files).toContain(f); expect(files.filter((f) => f.startsWith('snap-')).length).toBeGreaterThan(100);
  // Something else on screen, then back.
  await drop(s.page, modelFile(s.dir, 'Wing')); await expect(s.page.locator('.top span')).toHaveText('wing', { timeout: 20_000 });
  await s.page.getByRole('button', { name: 'Saved runs' }).click(); await s.page.getByTestId('runs').getByRole('button', { name: 'Open' }).click(); await expect(phase('finished')).toBeVisible({ timeout: 20_000 });
  expect(await s.page.getByTestId('cd').innerText()).toBe(cd); expect(await s.page.getByTestId('extra').innerText()).toBe(extra);
  if (shot) { await s.page.keyboard.press('3'); await s.page.waitForTimeout(800); await s.page.screenshot({ path: `${shot}/reopened.png` }); }
});
test('offers the earlier result instead of repeating a run', async () => {
  await s.page.getByTestId('run').click(); await expect(s.page.getByRole('dialog', { name: 'Already run' })).toBeVisible({ timeout: 20_000 }); await s.page.getByRole('button', { name: 'Open it' }).click(); await expect(phase('finished')).toBeVisible({ timeout: 20_000 });
});
test('checks accuracy on this Mac and puts the model back', async () => {
  test.setTimeout(240_000); await s.app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]!.webContents.send('menu', 'validation'); });
  await s.page.getByLabel('Grid to check').selectOption('Preview'); await s.page.getByTestId('validate').click(); await expect(s.page.getByTestId('checks').locator('tbody')).not.toContainText('Not run', { timeout: 220_000 });
  console.log(`[measured] ${(await s.page.getByTestId('checks').innerText()).replace(/\n+/g, ' ')}`); await expect(s.page.locator('.top span')).toHaveText('car'); if (shot) await s.page.screenshot({ path: `${shot}/validation.png` });
});
test('deletes a run and logs no problems', async () => {
  await s.page.keyboard.press('Escape'); await s.page.getByRole('button', { name: 'Saved runs' }).click(); if (shot) await s.page.screenshot({ path: `${shot}/runs.png` }); const list = s.page.getByTestId('runs').locator('li'), n = await list.count();
  const car = list.filter({ hasText: 'car' }).last(); await car.getByRole('button', { name: 'Delete' }).click(); await s.page.getByRole('button', { name: 'Delete for good' }).click(); await expect(list).toHaveCount(n - 1); expect(s.problems).toEqual([]); expect(existsSync(join(s.dir, 'data', 'Runs'))).toBe(true);
});
