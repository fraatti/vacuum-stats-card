/**
 * Unit normalisation. The computation works in kWh (energy counter), W (power),
 * m² (area) and minutes (robot cleaning time); sensors in other units are converted.
 */
export interface Units {
  energy?: string | null;
  power?: string | null;
  area?: string | null;
  cleaningTime?: string | null;
}

const ENERGY_TO_KWH: Record<string, number> = { Wh: 0.001, kWh: 1, MWh: 1000, GWh: 1e6, mWh: 1e-6 };
const POWER_TO_W: Record<string, number> = { mW: 0.001, W: 1, kW: 1000, MW: 1e6 };
const AREA_TO_M2: Record<string, number> = {
  "m²": 1,
  m2: 1,
  "cm²": 1e-4,
  "km²": 1e6,
  "ft²": 0.09290304,
  ft2: 0.09290304,
  "in²": 0.00064516,
  "yd²": 0.83612736,
};
const TIME_TO_MIN: Record<string, number> = { s: 1 / 60, min: 1, h: 60, d: 1440 };

const factor = (table: Record<string, number>, unit: string | null | undefined): number =>
  unit != null && unit in table ? table[unit]! : 1;

export const energyFactor = (u?: string | null) => factor(ENERGY_TO_KWH, u);
export const powerFactor = (u?: string | null) => factor(POWER_TO_W, u);
export const areaFactor = (u?: string | null) => factor(AREA_TO_M2, u);
export const timeFactor = (u?: string | null) => factor(TIME_TO_MIN, u);
