import type { Role } from "./stats";

export type Period = "7d" | "30d" | "12m" | "all";
export type Section = "kpis" | "timeseries" | "sessions" | "energy" | "metrics" | "battery" | "timeline";
export type SeriesMetric = "energy" | "sessions" | "time" | "area";

export const ALL_SECTIONS: Section[] = ["kpis", "timeseries", "sessions", "energy", "metrics", "battery", "timeline"];
export const PERIODS: Period[] = ["7d", "30d", "12m", "all"];

export interface VacuumStatsCardConfig {
  type: string;
  /** The vacuum entity. Required. */
  entity: string;
  title?: string;
  period?: Period;
  sections?: Section[];
  /** Energy counter (kWh) measuring the dock's outlet. */
  energy_entity?: string;
  /** Power sensor (W) measuring the dock's outlet. */
  power_entity?: string;
  /** Override auto-discovered entities by role. */
  entities?: Partial<Record<Role, string>>;
  /** How many sessions the list shows before "show more". */
  session_rows?: number;
  /** Widest the card grows, in px (e.g. in a panel view). No limit by default. */
  max_width?: number;
  /** Testing/demo only: pretend the current time is this ISO date. */
  debug_now?: string;
}

export const DEFAULT_CONFIG = {
  period: "30d" as Period,
  sections: ALL_SECTIONS,
  session_rows: 5,
};

/** Days of recorder history to read for a period (the recorder rarely keeps more than a year). */
export function periodDays(p: Period): number {
  return p === "7d" ? 7 : p === "30d" ? 30 : 366;
}
