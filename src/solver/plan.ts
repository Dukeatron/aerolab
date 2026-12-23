// Solver settings from real-world quantities (SPEC 4.2, 5.1, 5.2).
import { latticeSpeed, lesFor, wallModelFor } from './settings';
import type { Ground, RunSettings, SurfaceAirflow } from './types';

export interface AirConditions { /** °C */ temperature: number; /** hPa */ pressure: number; /** % */ humidity: number }
export const STANDARD_AIR: AirConditions = { temperature: 15, pressure: 1013.25, humidity: 0 };
/** Density (moist ideal gas), kinematic viscosity (Sutherland) and speed of sound. */
export function airFrom(c: AirConditions): { density: number; viscosity: number; sound: number } {
  const T = c.temperature + 273.15, steam = (c.humidity / 100) * 611.2 * Math.exp((17.62 * c.temperature) / (243.12 + c.temperature)), density = (c.pressure * 100 - steam) / (287.053 * T) + steam / (461.495 * T);
  return { density, viscosity: (1.458e-6 * T ** 1.5) / (T + 110.4) / density, sound: Math.sqrt(1.4 * 287.053 * T) };
}
/** Air at 15 °C and 1013 hPa. */
export const AIR = airFrom(STANDARD_AIR);
export function planRun(sizeMetres: number, kmh: number, N: number, ground: Ground, airflow: SurfaceAirflow = 'auto', viscosity = AIR.viscosity): RunSettings {
  const Re = Math.max(1, ((kmh / 3.6) * sizeMetres) / viscosity);
  return { U: latticeSpeed(N, Re), Re, ground, les: lesFor(Re), wallModel: wallModelFor(airflow, Re) };
}
