import type { ImportReply } from './import-helper';

// The typed surface between the sandboxed window and the main process.
import type { Ask as PrecisionAsk, Outcome as PrecisionOutcome, Progress as PrecisionProgress } from './precision';

export interface MacInfo {
  chip: string; totalMemory: number; cpus: number; macos: string; onBattery: boolean;
  electron: string; appVersion: string; dataDir: string; reportOnly: boolean;
}
export type MenuCommand = 'open' | 'save' | 'export' | 'settings' | 'present' | 'help' | 'screenshot' | 'frame' | 'validation';
export type ThermalState = 'unknown' | 'nominal' | 'fair' | 'serious' | 'critical';

export interface RunFiles {
  list(): Promise<{ id: string; meta: unknown; bytes: number }[]>; files(id: string): Promise<{ name: string; bytes: number }[]>;
  read(id: string, name: string): Promise<Uint8Array | null>; write(id: string, name: string, data: Uint8Array): Promise<void>;
  /** Deletes a run, or only its files that start with `prefix`. */
  remove(id: string, prefix?: string): Promise<void>; /** Free disk space in bytes. */ free(): Promise<number>;
}
export interface AeroApi {
  runs: RunFiles;
  info(): Promise<MacInfo>;
  /** Remembers the last start-up GPU report, which `--gpu-report` also prints. */
  gpuReport(report: Record<string, unknown>): void;
  chooseFiles(): Promise<string[]>;
  importPaths(paths: string[], o?: { deflection?: number; time?: number }): Promise<ImportReply>;
  /** The path of a file dropped on the window. */
  pathOf(file: File): string;
  precision: { find(): Promise<{ version: string | null; install: string }>; start(a: PrecisionAsk, gate: boolean): Promise<PrecisionOutcome>; stop(): void; onProgress(fn: (p: PrecisionProgress) => void): () => void };
  fullScreen(on: boolean): Promise<void>;
  /** Opens or closes the presenter's window, on a second display when there is one. */
  presenter(on: boolean): void;
  /** Asks where to put a new folder. Null when cancelled. */
  exportFolder(name: string): Promise<{ token: string; path: string } | null>;
  exportFile(token: string, name: string, data: Uint8Array): Promise<void>;
  /** Copies a run's flow pictures into an exported folder on disk, and says how many. */
  exportSnapshots(token: string, id: string): Promise<number>;
  /** Reads an .aerolab file, and nothing else. */
  readProject(path: string): Promise<Uint8Array | null>;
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
