import { create } from 'zustand';
import type { Estimate } from '../analysis/statistics';
import type { Level, RunMeta } from '../analysis/run';
import { NO_USER } from '../record/collect';
import { type AirConditions, STANDARD_AIR } from '../solver/plan';
import type { Tab } from './Explorer';
import type { Sweep } from '../analysis/sweep';
import type { CheckResult } from '../analysis/reference';
import type { Placement } from '../geometry/place';
import type { Preset, Tunnel } from '../geometry/tunnel';
import type { Understanding } from '../import/understand';
import type { Look } from '../render/view';
import type { SurfaceAirflow } from '../solver/types';
import type { MacInfo } from '../../electron/api';
import type { GateResult } from './precise';
import type { GpuReport } from './gpu';

export type Phase = 'empty' | 'opening' | 'ready' | 'preparing' | 'running' | 'paused' | 'finished' | 'failed';
export interface Outcome {
  cd: Estimate; cl: Estimate; cs: Estimate; now: { cd: number; cl: number; cs: number };
  /** Speed, size and grid the run was made with. */
  kmh: number; Re: number; N: number; airflow: SurfaceAirflow; wallModel: boolean; area: number; blockage: number; type: Placement['type']; wind: number; /** Set for Precision runs. */ precision?: RunMeta['precision'] & { passed: boolean; solver: string };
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
  air: AirConditions; user: RunMeta['user']; level: Level; /** Wind profile exponent for objects on fixed ground. */ wind: number;
  /** Counts up whenever new data can be read from `current()`. */
  data: number; runId: string; runs: Saved[]; free: number;
  sheet: Sheet; /** An earlier run with the same model and settings. */ same: Saved | null;
  /** The reference shape on screen, and the check or sweep in progress. */
  /** Data Explorer: open tab, chosen entry, and entries picked for the report. */
  /** The show on screen, played from a saved run. */
  show: { run: string; loop: boolean } | null;
  /** Runs chosen for comparison, the first being the one others are measured against. */
  compare: string[]; tab: Tab; entry: string; report: string[];
  /** Precision mode: the grid chosen, OpenFOAM if found, gate results on this Mac, and the run in progress. */
  mode: 'live' | 'precision'; fine: Fine; foam: { version: string | null; install: string } | null; gates: GateResult[]; precise: Precise | null;
  check: string; checking: string; checks: CheckResult[]; sweeps: Sweep[]; /** Points to record, in metres on the object. */ probes: { at: [number, number, number]; name: string }[]; adding: boolean; /** What the last grid check or Run both found. */ verdict: string;
}
export type Fine = 64 | 128 | 256;
export interface Precise { step: number; of: number; say: string; cells: number; iteration: number; iterations: number; t: number[]; cd: number[]; cl: number[]; residuals: number[][]; slice: Float32Array | null; /** Newtons per unit of coefficient. */ qA: number; exact: boolean }
export type Sheet = '' | 'runs' | 'validation' | 'data' | 'compare' | 'export' | 'present';
export interface Saved { id: string; bytes: number; meta: RunMeta }
export const initial: State = {
  phase: 'empty', name: '', busy: '', error: null, notice: '', info: null, gpu: null, mlups: 0, understanding: null, parts: [], notes: [], warnings: [], triangles: 0,
  size: [1, 1, 1], frontal: 1, duration: 0, time: 0, splitDone: false, placement: null, kmh: 120, preset: 'Standard', airflow: 'auto', turbo: false,
  look: { view: 'air', axis: 1, at: 0.5, scale: 'speed', average: false, dark: true, particles: 80_000, rake: null, custom: null, tilt: 0, level: 0 }, outcome: null, stale: false, progress: 0, secondsLeft: 0, tunnel: null, fps: 0, askBattery: false,
  air: STANDARD_AIR, user: NO_USER, level: 'Everything', wind: 0, data: 0, runId: '', runs: [], free: Infinity, sheet: '', same: null, show: null, compare: [], tab: 'Forces', entry: 'drag', report: [], mode: 'live', fine: 128, foam: null, gates: [], precise: null, check: '', checking: '', checks: [], sweeps: [], probes: [], adding: false, verdict: '',
};
export const useApp = create<State>(() => initial);
export const set = useApp.setState;
export const get = useApp.getState;
