// Development: Vite with hot reload, and Electron pointed at it.
import { spawn } from 'node:child_process';
import electron from 'electron';
import { createServer } from 'vite';
await import('./build-main.mjs');
const server = await (await createServer()).listen();
const child = spawn(electron, ['.', ...process.argv.slice(2)], { stdio: 'inherit', env: { ...process.env, AEROLAB_DEV_URL: 'http://localhost:5199/' } });
child.on('exit', async (code) => { await server.close(); process.exit(code ?? 0); });
