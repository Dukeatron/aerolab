import { contextBridge, ipcRenderer } from 'electron';
import type { AeroApi } from './api';

const on = <T>(channel: string, fn: (v: T) => void): (() => void) => {
  const h = (_: unknown, v: T) => fn(v);
  ipcRenderer.on(channel, h);
  return () => { ipcRenderer.removeListener(channel, h); };
};
const api: AeroApi = {
  info: () => ipcRenderer.invoke('info'),
  gpuReport: (r) => ipcRenderer.send('gpu-report', r),
  onMenu: (fn) => on('menu', fn),
  onThermal: (fn) => on('thermal', fn),
};
contextBridge.exposeInMainWorld('aero', api);
