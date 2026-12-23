import { expect, test } from '@playwright/test';
import { modelFile, open } from './app';

test('opens a car from Finder and runs it at Standard to the end', async () => {
  test.setTimeout(150_000);
  const s = await open(), shot = process.env.AEROLAB_SHOTS;
  try {
    await expect(s.page.getByRole('button', { name: 'Car' })).toBeEnabled({ timeout: 20_000 });
    await s.app.evaluate(({ app }, f) => { app.emit('open-file', { preventDefault() {} }, f); }, modelFile(s.dir, 'Car')); await expect(s.page.getByTestId('run')).toBeEnabled({ timeout: 20_000 }); await s.page.getByTestId('run').click();
    await expect(s.page.locator('[data-phase=running]')).toBeVisible({ timeout: 20_000 });
    await expect(s.page.locator('[data-phase=finished]')).toBeVisible({ timeout: 130_000 });
    const badge = await s.page.getByTestId('badge').innerText(); console.log(`[measured] ${badge}: ${(await s.page.getByTestId('results').innerText()).replace(/\n+/g, ' ')}`);
    expect(['Trend only', 'Not settled']).toContain(badge); expect(await s.page.getByTestId('graph').locator('canvas').count()).toBe(1);
    if (shot) await s.page.emulateMedia({ colorScheme: 'dark' });
    if (shot) for (const [n, key, avg] of [['air', '1', false], ['slice', '2', true]] as const) { await s.page.keyboard.press(key); if (avg) await s.page.getByRole('button', { name: 'Average' }).click(); await s.page.waitForTimeout(1200); await s.page.screenshot({ path: `${shot}/${n}.png` }); }
    expect(s.problems).toEqual([]);
  } finally { await s.app.close(); }
});
