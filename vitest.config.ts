import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    pool: 'forks',
    reporters: ['verbose'],
    silent: false,
    testTimeout: 600_000,
    projects: [
      { extends: true, test: { name: 'unit', include: ['tests/unit/**/*.test.ts'] } },
      { extends: true, test: { name: 'physics', include: ['tests/physics/**/*.test.ts'], maxWorkers: 3 } },
      { extends: true, test: { name: 'import', include: ['tests/import/**/*.test.ts'], maxWorkers: 4 } },
    ],
  },
});
