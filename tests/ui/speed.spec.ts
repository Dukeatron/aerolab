import { expect, test } from '@playwright/test';
import { drop, modelFile, open } from './app';

// Vortices and Wake once took so much of the graphics chip that a 13 second run needed over 90.
test('no view slows the solver to less than half', async () => {
  test.setTimeout(120_000); const s = await open(), p = () => s.page.getByTestId('progress').evaluate((e: HTMLProgressElement) => e.value), speed: Record<string, number> = {}; await drop(s.page, modelFile(s.dir, 'Car')); await s.page.locator('[data-phase=ready]').waitFor({ timeout: 20_000 }); await s.page.locator('#grid').selectOption('Preview'); await expect(s.page.getByTestId('run')).toBeEnabled({ timeout: 20_000 }); await s.page.getByTestId('run').click(); await s.page.locator('[data-phase=running]').waitFor({ timeout: 20_000 });
  for (const [k, n] of [['1', 'Air'], ['5', 'Wake'], ['4', 'Vortices']] as const) { await s.page.keyboard.press(k); await s.page.waitForTimeout(600); const a = await p(), t = Date.now(); await s.page.waitForTimeout(1800); const b = await p(); expect(b, 'the run ended too early to measure').toBeLessThan(1); speed[n] = ((b - a) * 1e5) / (Date.now() - t); if (process.env.AEROLAB_SHOTS) await s.page.screenshot({ path: `${process.env.AEROLAB_SHOTS}/speed-${n}.png` }); }
  console.log(`[measured] solving speed, % of the run per second: ${Object.entries(speed).map(([n, v]) => `${n} ${v.toFixed(1)}`).join(', ')}`); for (const n of ['Wake', 'Vortices']) expect(speed[n], n).toBeGreaterThan(speed.Air! / 2); await s.app.close();
});
