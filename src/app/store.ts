import { create } from 'zustand';
import type { Estimate } from '../analysis/statistics';
import type { Placement } from '../geometry/place';
import type { Preset, Tunnel } from '../geometry/tunnel';
import type { Understanding } from '../import/understand';
import type { Look } from '../render/view';
import type { SurfaceAirflow } from '../solver/types';
import type { MacInfo } from '../../electron/api';
import type { GpuReport } from './gpu';

export type Phase = 'empty' | 'opening' | 'ready' | 'preparing' | 'running' | 'paused' | 'finished' | 'failed';
export interface Outcome {
  cd: Estimate; cl: Estimate; cs: Estimate; now: { cd: number; cl: number; cs: number };
  /** Speed, size and grid the run was made with. */
  kmh: number; Re: number; N: number; airflow: SurfaceAirflow; wallModel: boolean; area: number; blockage: number; type: Placement['type'];
}
export interface State {
  phase: Phase; name: string; busy: string; error: { message: string; fix: string } | null; notice: string;
  info: MacInfo | null; gpu: GpuReport | null; mlups: number;
  understanding: Understanding | null; parts: string[]; notes: string[]; warnings: string[]; triangles: number;
  size: [number, number, number]; frontal: number; duration: number; time: number; splitDone: boolean;
  placement: Placement | null; kmh: number; preset: Preset; airflow: SurfaceAirflow; turbo: boolean;
  look: Look; outcome: Outcome | null;
  /** Set when a setting changed after the run and it needs repeating. */
  stale: boolean;
  /** 0 to 1. */
  progress: number; secondsLeft: number; tunnel: Tunnel | null; fps: number;
  askBattery: boolean;
}
export const initial: State = {
  phase: 'empty', name: '', busy: '', error: null, notice: '', info: null, gpu: null, mlups: 0, understanding: null, parts: [], notes: [], warnings: [], triangles: 0,
  size: [1, 1, 1], frontal: 1, duration: 0, time: 0, splitDone: false, placement: null, kmh: 120, preset: 'Standard', airflow: 'auto', turbo: false,
  look: { view: 'air', axis: 1, at: 0.5, scale: 'speed', average: false, dark: true, particles: 80_000 }, outcome: null, stale: false, progress: 0, secondsLeft: 0, tunnel: null, fps: 0, askBattery: false,
};
export const useApp = create<State>(() => initial);
export const set = useApp.setState;
export const get = useApp.getState;
