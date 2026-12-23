// The typed surface between the sandboxed window and the main process.
export interface MacInfo {
  chip: string; totalMemory: number; cpus: number; macos: string; onBattery: boolean;
  electron: string; appVersion: string; dataDir: string;
}
export type MenuCommand = 'open' | 'save' | 'export' | 'settings' | 'present' | 'help' | 'screenshot' | 'frame' | 'validation';
export type ThermalState = 'unknown' | 'nominal' | 'fair' | 'serious' | 'critical';

export interface AeroApi {
  info(): Promise<MacInfo>;
  /** Remembers the last start-up GPU report, which `--gpu-report` also prints. */
  gpuReport(report: Record<string, unknown>): void;
  onMenu(fn: (c: MenuCommand) => void): () => void;
  onThermal(fn: (s: ThermalState) => void): () => void;
}
declare global { interface Window { aero: AeroApi } }
