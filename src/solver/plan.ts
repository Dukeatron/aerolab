// Solver settings from real-world quantities (SPEC 4.2, 5.1, 5.2).
import { latticeSpeed, lesFor, wallModelFor } from './settings';
import type { Ground, RunSettings, SurfaceAirflow } from './types';

/** Air at 15 °C and 1013 hPa. */
export const AIR = { density: 1.225, viscosity: 1.47e-5, sound: 340.3 };
export function planRun(sizeMetres: number, kmh: number, N: number, ground: Ground, airflow: SurfaceAirflow = 'auto', viscosity = AIR.viscosity): RunSettings {
  const Re = Math.max(1, ((kmh / 3.6) * sizeMetres) / viscosity);
  return { U: latticeSpeed(N, Re), Re, ground, les: lesFor(Re), wallModel: wallModelFor(airflow, Re) };
}
