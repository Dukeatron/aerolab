// Bundles the main process and the sandboxed preload script.
import { copyFile, mkdir } from 'node:fs/promises';
import { build } from 'esbuild';
const shared = { bundle: true, platform: 'node', target: 'node24', external: ['electron'], logLevel: 'warning', sourcemap: false };
await Promise.all([
  build({ ...shared, format: 'cjs', entryPoints: ['electron/main.ts'], outfile: 'out/main/main.cjs' }),
  // The WASM readers stay in node_modules, next to their .wasm files. import.meta is only a fallback that is never used here.
  build({ ...shared, format: 'cjs', entryPoints: ['electron/import-helper.ts'], outfile: 'out/main/import-helper.cjs', define: { 'import.meta.url': '"file:///"' } }),
  build({ ...shared, format: 'cjs', entryPoints: ['electron/preload.ts'], outfile: 'out/preload/preload.cjs' }),
]);
// electron-builder drops every folder called "examples", so the decoder is shipped beside the helper instead.
await mkdir('out/main', { recursive: true });
await copyFile('node_modules/three/examples/jsm/libs/draco/gltf/draco_decoder.js', 'out/main/draco_decoder.js');
