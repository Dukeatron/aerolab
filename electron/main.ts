import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { cpus, totalmem } from 'node:os';
import { extname, join, normalize, sep } from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, net, Notification, powerMonitor, powerSaveBlocker, protocol, screen, session } from 'electron';
import type { MacInfo } from './api';
import { importFiles, readAll, readFiles } from './importer';
import { type Ask, Precision } from './precision';
import { buildMenu } from './menu';
import { RunStore } from './runs';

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

let win: BrowserWindow | null = null, notes: BrowserWindow | null = null;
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
  win.on('closed', () => { notes?.close(); win = null; ready = false; });
  win.webContents.on('did-start-loading', () => { ready = false; });
  void win.loadURL(dev ?? 'app://aerolab/index.html');
}

function macInfo(): MacInfo {
  let chip = cpus()[0]?.model ?? 'Unknown';
  try { chip = execFileSync('/usr/sbin/sysctl', ['-n', 'machdep.cpu.brand_string'], { encoding: 'utf8' }).trim(); } catch { /* keep the generic name */ }
  return { chip, totalMemory: totalmem(), cpus: cpus().length, macos: process.getSystemVersion(), onBattery: powerMonitor.isOnBatteryPower(),
    electron: process.versions.electron, appVersion: app.getVersion(), dataDir: app.getPath('userData'), reportOnly };
}

// Files opened from the Dock, Finder or Open Recent. Kept until the window can take them.
const queue: string[] = [];
let ready = false;
function openPath(p: string): void {
  if (win && ready) win.webContents.send('open-paths', [p]); else { queue.push(p); if (app.isReady() && !win) createWindow(); }
}
app.on('open-file', (e, p) => { e.preventDefault(); openPath(p); });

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
  ipcMain.handle('choose', async () => win ? (await dialog.showOpenDialog(win, { properties: ['openFile', 'openDirectory', 'multiSelections'], message: 'Choose a 3D model, a ZIP file or a folder' })).filePaths : []);
  ipcMain.handle('import', async (_e, paths: string[], o: { deflection?: number; time?: number }) => {
    try {
      const files = await readAll(paths), r = await importFiles({ files, ...o });
      if (r.ok) app.addRecentDocument(paths[0]!);
      return r;
    } catch { return { ok: false, reason: 'damaged', message: 'This file could not be opened.', fix: 'Check that it still exists and that you are allowed to read it.' }; }
  });
  const precise = new Precision(); app.on('will-quit', () => precise.stop());
  ipcMain.handle('precision:find', () => precise.find()); ipcMain.handle('precision:start', (_e, a: Ask, gate: boolean) => precise.start(a, !!gate, (p) => win?.webContents.send('precision', p))); ipcMain.on('precision:stop', () => precise.stop());
  ipcMain.handle('fullscreen', (_e, on: boolean) => { if (win && win.isFullScreen() !== !!on) win.setFullScreen(!!on); });
  ipcMain.on('presenter', (_e, on: boolean) => {
    if (!on || !win) { notes?.close(); return; } if (notes) { notes.focus(); return; }
    const here = screen.getDisplayMatching(win.getBounds()), a = (screen.getAllDisplays().find((q) => q.id !== here.id) ?? here).workArea;
    notes = new BrowserWindow({ x: a.x + 40, y: a.y + 40, width: Math.min(1000, a.width - 80), height: Math.min(680, a.height - 80), title: 'Presenter', webPreferences: { preload: join(__dirname, '../preload/preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } });
    notes.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); notes.webContents.on('will-navigate', (e) => e.preventDefault()); notes.on('closed', () => { notes = null; }); void notes.loadURL(`${dev ?? 'app://aerolab/index.html'}?presenter`);
  });
  const folders = new Map<string, string>(); // only folders the user chose in this session can be written to
  ipcMain.handle('export:folder', async (_e, name: string) => {
    const r = win && await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], message: 'Choose where to put the exported folder', buttonLabel: 'Export here' }); if (!r?.filePaths[0]) return null;
    const base = join(r.filePaths[0], String(name).replace(/[/:\\]/g, '-').replace(/^\.+/, '') || 'AeroLab data'); let path = base; for (let i = 2; existsSync(path); i++) path = `${base} ${i}`; mkdirSync(path); const token = randomUUID(); folders.set(token, path); return { token, path };
  });
  ipcMain.handle('export:file', async (_e, token: string, name: string, data: Uint8Array) => { const dir = folders.get(token); if (!dir || !/^[A-Za-z0-9][A-Za-z0-9 _-]*\.[a-z0-9]{2,5}$/.test(name)) throw new Error('Not an export folder'); await writeFile(join(dir, name), data); });
  ipcMain.handle('export:snapshots', async (_e, token: string, id: string) => { const dir = folders.get(token); if (!dir) throw new Error('Not an export folder'); return store.copySnapshots(id, dir); });
  ipcMain.handle('project:read', async (_e, p: string) => { try { return extname(p) === '.aerolab' && (await stat(p)).size < 2e9 ? await readFile(p) : null; } catch { return null; } });
  ipcMain.handle('save', async (_e, name: string, data: Uint8Array) => {
    const r = win && await dialog.showSaveDialog(win, { defaultPath: join(app.getPath('pictures'), name.replace(/[/:]/g, '-')) });
    if (!r?.filePath) return false; writeFileSync(r.filePath, data); return true;
  });
  const store = new RunStore(join(app.getPath('userData'), 'Runs'));
  const tidied = store.tidy().catch(() => undefined); ipcMain.handle('runs:list', async () => { await tidied; return store.list(); }); ipcMain.handle('runs:free', () => store.free()); ipcMain.handle('runs:files', (_e, id: string) => store.files(id));
  ipcMain.handle('runs:write', (_e, id: string, name: string, data: Uint8Array) => store.write(id, name, data)); ipcMain.handle('runs:read', (_e, id: string, name: string) => store.read(id, name)); ipcMain.handle('runs:remove', (_e, id: string, prefix?: string) => store.remove(id, prefix));
  ipcMain.on('open-ready', () => { ready = true; if (queue.length) win?.webContents.send('open-paths', queue.splice(0)); });
  let awake = -1;
  ipcMain.on('running', (_e, onNow: boolean) => {
    if (onNow && awake < 0) awake = powerSaveBlocker.start('prevent-app-suspension');
    else if (!onNow && awake >= 0) { powerSaveBlocker.stop(awake); awake = -1; }
  });
  ipcMain.on('progress', (_e, v: number) => win?.setProgressBar(v));
  ipcMain.on('notify', (_e, title: string, body: string) => { if (win && !win.isFocused() && Notification.isSupported()) new Notification({ title, body }).show(); });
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
