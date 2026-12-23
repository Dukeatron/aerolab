import type { ImportReply } from './import-helper';

// The typed surface between the sandboxed window and the main process.
export interface MacInfo {
  chip: string; totalMemory: number; cpus: number; macos: string; onBattery: boolean;
  electron: string; appVersion: string; dataDir: string; reportOnly: boolean;
}
export type MenuCommand = 'open' | 'save' | 'export' | 'settings' | 'present' | 'help' | 'screenshot' | 'frame' | 'validation';
export type ThermalState = 'unknown' | 'nominal' | 'fair' | 'serious' | 'critical';

export interface AeroApi {
  info(): Promise<MacInfo>;
  /** Remembers the last start-up GPU report, which `--gpu-report` also prints. */
  gpuReport(report: Record<string, unknown>): void;
  chooseFiles(): Promise<string[]>;
  importPaths(paths: string[], o?: { deflection?: number; time?: number }): Promise<ImportReply>;
  /** The path of a file dropped on the window. */
  pathOf(file: File): string;
  saveFile(name: string, data: Uint8Array): Promise<boolean>;
  /** Keeps the Mac awake while true. */
  running(on: boolean): void;
  /** Dock progress, 0 to 1; negative hides it. */
  progress(v: number): void;
  notify(title: string, body: string): void;
  onOpen(fn: (paths: string[]) => void): () => void;
  onMenu(fn: (c: MenuCommand) => void): () => void;
  onThermal(fn: (s: ThermalState) => void): () => void;
}
declare global { interface Window { aero: AeroApi } }
