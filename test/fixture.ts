import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { HistoryInput, Role, StatePoint } from "../src/stats";

export interface Fixture {
  time_zone: string;
  range: { start: string; end: string };
  states: Record<string, StatePoint[]>;
}

export const SAROS20_ROLES: Record<Role, string> = {
  vacuum: "vacuum.saros_20",
  status: "sensor.saros_20_status",
  battery: "sensor.saros_20_battery",
  area: "sensor.saros_20_cleaning_area",
  cleaningTime: "sensor.saros_20_cleaning_time",
  mopAttached: "binary_sensor.saros_20_mop_attached",
  cleaningMode: "select.saros_20_cleaning_mode",
  drying: "sensor.saros_20_dock_mop_drying_remaining_time",
  map: "select.saros_20_selected_map",
  error: "sensor.saros_20_vacuum_error",
  power: "sensor.dock_plug_power",
  energy: "sensor.dock_plug_energy",
};

export function loadFixture(): Fixture {
  const path = fileURLToPath(new URL("./fixtures/saros20_sample.json", import.meta.url));
  return JSON.parse(readFileSync(path, "utf8")) as Fixture;
}

export function toInput(fx: Fixture, roles: Partial<Record<Role, string>> = SAROS20_ROLES): HistoryInput {
  const input: HistoryInput = {};
  for (const [role, id] of Object.entries(roles) as [Role, string][]) {
    const s = fx.states[id];
    if (s) input[role] = s;
  }
  return input;
}
