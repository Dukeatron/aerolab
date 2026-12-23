import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  worker: { format: 'es' },
  build: { outDir: 'out/renderer', target: 'esnext', chunkSizeWarningLimit: 6000, emptyOutDir: true },
  server: { port: 5199, strictPort: true },
});
