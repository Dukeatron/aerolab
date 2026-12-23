import { defineConfig } from '@playwright/test';
// One window at a time: every test uses the whole GPU, and frame rates are measured.
export default defineConfig({ testDir: 'tests/ui', workers: 1, timeout: 60_000, reporter: 'list', outputDir: 'out/ui' });
