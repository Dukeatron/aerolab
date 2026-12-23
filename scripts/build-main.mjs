// Bundles the main process and the sandboxed preload script.
import { build } from 'esbuild';
const shared = { bundle: true, platform: 'node', target: 'node24', external: ['electron'], logLevel: 'warning', sourcemap: false };
await Promise.all([
  build({ ...shared, format: 'cjs', entryPoints: ['electron/main.ts'], outfile: 'out/main/main.cjs' }),
  build({ ...shared, format: 'cjs', entryPoints: ['electron/preload.ts'], outfile: 'out/preload/preload.cjs' }),
]);
