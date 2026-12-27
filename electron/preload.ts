import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { AeroApi } from './api';

const on = <T>(channel: string, fn: (v: T) => void): (() => void) => {
  const h = (_: unknown, v: T) => fn(v);
  ipcRenderer.on(channel, h);
  return () => { ipcRenderer.removeListener(channel, h); };
};
const api: AeroApi = {
  runs: {
    list: () => ipcRenderer.invoke('runs:list'), files: (id) => ipcRenderer.invoke('runs:files', id), read: (id, n) => ipcRenderer.invoke('runs:read', id, n),
    write: (id, n, d) => ipcRenderer.invoke('runs:write', id, n, d), remove: (id, p) => ipcRenderer.invoke('runs:remove', id, p), free: () => ipcRenderer.invoke('runs:free'),
  },
  info: () => ipcRenderer.invoke('info'),
  gpuReport: (r) => ipcRenderer.send('gpu-report', r),
  chooseFiles: () => ipcRenderer.invoke('choose'),
  importPaths: (paths, o) => ipcRenderer.invoke('import', paths, o ?? {}),
  pathOf: (f) => webUtils.getPathForFile(f),
  precision: { find: () => ipcRenderer.invoke('precision:find'), start: (a, g) => ipcRenderer.invoke('precision:start', a, g), stop: () => ipcRenderer.send('precision:stop'), onProgress: (fn) => { const f = (_e: unknown, p: Parameters<typeof fn>[0]): void => fn(p); ipcRenderer.on('precision', f); return () => { ipcRenderer.off('precision', f); }; } },
  fullScreen: (on) => ipcRenderer.invoke('fullscreen', on), presenter: (on) => ipcRenderer.send('presenter', on),
  exportFolder: (n) => ipcRenderer.invoke('export:folder', n), exportFile: (t, n, d) => ipcRenderer.invoke('export:file', t, n, d), exportSnapshots: (t, id) => ipcRenderer.invoke('export:snapshots', t, id), readProject: (p) => ipcRenderer.invoke('project:read', p),
  saveFile: (n, d) => ipcRenderer.invoke('save', n, d),
  running: (v) => ipcRenderer.send('running', v),
  progress: (v) => ipcRenderer.send('progress', v),
  notify: (t, b) => ipcRenderer.send('notify', t, b),
  onOpen: (fn) => { const off = on('open-paths', fn); ipcRenderer.send('open-ready'); return off; },
  onMenu: (fn) => on('menu', fn),
  onThermal: (fn) => on('thermal', fn),
};
contextBridge.exposeInMainWorld('aero', api);
