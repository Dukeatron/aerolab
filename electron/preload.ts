import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { AeroApi } from './api';

const on = <T>(channel: string, fn: (v: T) => void): (() => void) => {
  const h = (_: unknown, v: T) => fn(v);
  ipcRenderer.on(channel, h);
  return () => { ipcRenderer.removeListener(channel, h); };
};
const api: AeroApi = {
  info: () => ipcRenderer.invoke('info'),
  gpuReport: (r) => ipcRenderer.send('gpu-report', r),
  chooseFiles: () => ipcRenderer.invoke('choose'),
  importPaths: (paths, o) => ipcRenderer.invoke('import', paths, o ?? {}),
  pathOf: (f) => webUtils.getPathForFile(f),
  saveFile: (n, d) => ipcRenderer.invoke('save', n, d),
  running: (v) => ipcRenderer.send('running', v),
  progress: (v) => ipcRenderer.send('progress', v),
  notify: (t, b) => ipcRenderer.send('notify', t, b),
  onOpen: (fn) => { const off = on('open-paths', fn); ipcRenderer.send('open-ready'); return off; },
  onMenu: (fn) => on('menu', fn),
  onThermal: (fn) => on('thermal', fn),
};
contextBridge.exposeInMainWorld('aero', api);
