import { test } from '@playwright/test';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { drop, modelFile, open } from './app';

// Times each stage a user waits for. Not a pass or fail test: run it with AEROLAB_PROFILE=Standard (or another preset).
const preset = process.env.AEROLAB_PROFILE;
test('profile', async () => {
  test.skip(!preset, 'set AEROLAB_PROFILE to a preset'); test.setTimeout(900_000); const out: string[] = []; let at = Date.now(); const lap = (n: string): void => { const t = Date.now(); out.push(`${n} ${((t - at) / 1000).toFixed(2)} s`); at = t; };
  const s = await open(), phase = (p: string) => s.page.locator(`[data-phase=${p}]`).waitFor({ timeout: 600_000 }), run = s.page.getByTestId('run');
  await phase('empty'); lap('window'); await drop(s.page, modelFile(s.dir, 'Car')); await phase('ready'); lap('open car'); await s.page.locator('#grid').selectOption(preset!); await s.page.waitForFunction(() => !document.querySelector<HTMLButtonElement>('[data-testid=run]')!.disabled, null, { timeout: 60_000, polling: 20 }); lap('speed test');
  await run.click(); await phase('running'); if (process.env.TURBO) await s.page.getByLabel('Turbo').check(); lap('prepare'); await s.page.waitForFunction(() => document.querySelector('.app')!.textContent!.includes('Saving the results') || !!document.querySelector('[data-phase=finished]'), null, { timeout: 600_000, polling: 20 }); lap('solve'); await phase('finished'); lap('save');
  await s.page.getByRole('button', { name: 'More data' }).click(); await s.page.getByRole('tab', { name: 'All quantities', exact: true }).click(); const list = s.page.getByTestId('entries').locator('button'); await list.first().waitFor(); lap('data window'); const n = await list.count(); for (let i = 0; i < n; i++) await list.nth(i).click(); lap(`${n} quantities`); await s.page.keyboard.press('Escape');
  const dir = join(s.dir, 'out'); mkdirSync(dir); await s.app.evaluate(({ dialog }, d) => { dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [d] })) as unknown as typeof dialog.showOpenDialog; }, dir);
  await s.page.locator('.top').getByRole('button', { name: 'Export', exact: true }).click(); at = Date.now(); await s.page.locator('.runs li').filter({ hasText: 'All data' }).getByRole('button', { name: 'Export' }).click(); await s.page.getByText(/files were written/).waitFor({ timeout: 300_000 }); lap(`export ${readdirSync(join(dir, readdirSync(dir)[0]!)).length} files`);
  await drop(s.page, modelFile(s.dir, 'Wing')); await s.page.locator('.top span', { hasText: 'wing' }).waitFor(); at = Date.now(); await s.page.getByRole('button', { name: 'Saved runs' }).click(); await s.page.getByTestId('runs').getByRole('button', { name: 'Open' }).click(); await phase('finished'); lap('reopen');
  const report = JSON.parse(readFileSync(join(s.dir, 'data', 'gpu-report.json'), 'utf8')) as { mlups: number }; console.log(`[measured] ${preset}: speed test ${report.mlups.toFixed(0)} MLUPS | ${out.join(' | ')}`); await s.app.close();
});
