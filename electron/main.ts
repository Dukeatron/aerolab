import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { extname, join, normalize, sep } from 'node:path';
import { app, BrowserWindow, ipcMain, nativeTheme, net, powerMonitor, protocol, screen, session } from 'electron';
import type { MacInfo } from './api';
import { importFiles, readFiles } from './importer';
import { buildMenu } from './menu';

const dev = process.env.AEROLAB_DEV_URL;
const reportOnly = process.argv.includes('--gpu-report');
const checkAt = process.argv.indexOf('--import-check');
const ui = join(__dirname, '../renderer');
app.setName('AeroLab');
if (process.env.AEROLAB_DATA) app.setPath('userData', process.env.AEROLAB_DATA);
else app.setPath('userData', join(app.getPath('appData'), 'AeroLab'));

// A standard, secure scheme gives the page a real origin, so workers, WebGPU and CSP behave as on https.
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

export const CSP = [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self' blob:", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:", "media-src 'self' blob:", "font-src 'self'", "connect-src 'self' blob: data:", "base-uri 'none'", "form-action 'none'",
].join('; ');

let win: BrowserWindow | null = null;
const statePath = () => join(app.getPath('userData'), 'window.json');

function restoredBounds(): Electron.Rectangle | { width: number; height: number } {
  try {
    const b = JSON.parse(readFileSync(statePath(), 'utf8')) as Electron.Rectangle;
    const a = screen.getDisplayMatching(b).workArea;
    if (b.width >= 900 && b.height >= 600 && b.x < a.x + a.width - 100 && b.y < a.y + a.height - 100 && b.x + b.width > a.x + 100) return b;
  } catch { /* first launch */ }
  return { width: 1440, height: 900 };
}

function createWindow(): void {
  win = new BrowserWindow({
    ...restoredBounds(), minWidth: 900, minHeight: 600, show: !reportOnly, title: 'AeroLab', titleBarStyle: 'hiddenInset',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#16181b' : '#f4f5f6',
    webPreferences: { preload: join(__dirname, '../preload/preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  const save = () => { if (win && !win.isFullScreen()) writeFileSync(statePath(), JSON.stringify(win.getNormalBounds())); };
  win.on('close', save);
  win.on('closed', () => { win = null; });
  void win.loadURL(dev ?? 'app://aerolab/index.html');
}

function macInfo(): MacInfo {
  let chip = cpus()[0]?.model ?? 'Unknown';
  try { chip = execFileSync('/usr/sbin/sysctl', ['-n', 'machdep.cpu.brand_string'], { encoding: 'utf8' }).trim(); } catch { /* keep the generic name */ }
  return { chip, totalMemory: totalmem(), cpus: cpus().length, macos: process.getSystemVersion(), onBattery: powerMonitor.isOnBatteryPower(),
    electron: process.versions.electron, appVersion: app.getVersion(), dataDir: app.getPath('userData') };
}

if (!reportOnly && checkAt < 0 && !process.env.AEROLAB_DATA && !app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

/** `--import-check file...` opens each file through the real import helper, prints what it found, and quits. */
async function importCheck(paths: string[]): Promise<void> {
  await Promise.all(paths.map(async (p) => {
    const t = Date.now(), r = await importFiles({ files: await readFiles(p) });
    console.log('IMPORT ' + p.split('/').pop() + ' ' + (r.ok ? `ok ${r.model.via} ${r.model.parts.length} parts, ${r.understanding.type}` : `${r.reason}: ${r.message}`) + ` (${Date.now() - t} ms)`);
  }));
  app.quit();
}

void app.whenReady().then(() => {
  if (checkAt >= 0) return importCheck(process.argv.slice(checkAt + 1));
  mkdirSync(app.getPath('userData'), { recursive: true });
  protocol.handle('app', async (req) => {
    const path = normalize(join(ui, decodeURIComponent(new URL(req.url).pathname)));
    if (!path.startsWith(ui + sep) || !existsSync(path)) return new Response('Not found', { status: 404 });
    const res = await net.fetch('file://' + path.split(sep).map(encodeURIComponent).join('/'));
    const headers = new Headers(res.headers);
    headers.set('Content-Security-Policy', CSP);
    if (extname(path) === '.wasm') headers.set('Content-Type', 'application/wasm');
    return new Response(res.body, { status: res.status, headers });
  });
  session.defaultSession.setPermissionRequestHandler((_w, _p, done) => done(false));
  // Models never leave the Mac: refuse every request that is not local.
  session.defaultSession.webRequest.onBeforeRequest((d, done) => {
    const local = /^(app|blob|data|devtools|chrome-extension|file):/.test(d.url) || (!!dev && /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)[:/]/.test(d.url));
    done({ cancel: !local });
  });
  ipcMain.handle('info', macInfo);
  ipcMain.on('gpu-report', (_e, r: Record<string, unknown>) => {
    writeFileSync(join(app.getPath('userData'), 'gpu-report.json'), JSON.stringify(r, null, 2));
    if (reportOnly) { console.log('GPU ' + JSON.stringify(r)); app.quit(); }
  });
  powerMonitor.on('thermal-state-change', (e) => win?.webContents.send('thermal', (e as unknown as { state: string }).state));
  buildMenu((c) => win?.webContents.send('menu', c));
  createWindow();
  app.on('activate', () => { if (!win) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin' || reportOnly) app.quit(); });
