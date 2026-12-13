/** A state change: [unix seconds, raw state string]. */
export type StatePoint = [number, string];

/** Roles the computation understands. Only `vacuum` or `status` is required. */
export type Role =
  | "vacuum"
  | "status"
  | "battery"
  | "area"
  | "cleaningTime"
  | "mopAttached"
  | "cleaningMode"
  | "drying"
  | "map"
  | "error"
  | "power"
  | "energy";

/** Recorder history grouped by role. Each series sorted by time ascending. */
export type HistoryInput = Partial<Record<Role, StatePoint[]>>;

export interface StatsOptions {
  /** Start of the analysed range (unix s). Defaults to the first data point. */
  start?: number;
  /** End of the analysed range (unix s). Defaults to the last data point. */
  end?: number;
  /** IANA time zone for day buckets, e.g. "Europe/Helsinki". */
  timeZone?: string;
  /** A return to the dock followed by cleaning within this gap stays in the same session (s). */
  mergeGapS?: number;
  /** Minimum length of a mop-attached period to count as a mop phase (s). */
  minMopPhaseS?: number;
  /** Upper limit for the dock part after the robot returns (s). */
  maxDockPartS?: number;
  /** Power at or below this counts as standby when no status sensor is available (W). */
  standbyThresholdW?: number;
  /** Units of the sensors; defaults kWh, W, m², min. */
  units?: import("./units").Units;
  /** Also return a power and activity timeline for this range (defaults: the whole range, 300 s bins). */
  timeline?: { start?: number; end?: number; step?: number };
}

/**
 * Power and activity over time, for drawing. Times are unix seconds.
 * `power[i]` is the mean power (W) of the bin starting at `start + i * step`, or null where
 * less than half the bin has a reading. `peaks` are short spikes the mean hides (time, W).
 */
export interface TimelineData {
  start: number;
  step: number;
  power: (number | null)[] | null;
  bands: [number, number, Activity][];
  peaks: [number, number][];
}

export type SessionType =
  | "vacuum"
  | "mop"
  | "vacuum_and_mop"
  | "vacuum_then_mop"
  | "unknown";

export type Activity =
  | "standby"
  | "charging"
  | "charging_drying"
  | "drying"
  | "mop_washing"
  | "bin_emptying"
  | "cleaning"
  | "other"
  | "unknown";

export const ACTIVITIES: Activity[] = [
  "standby",
  "charging",
  "charging_drying",
  "drying",
  "mop_washing",
  "bin_emptying",
  "cleaning",
  "other",
  "unknown",
];

export type EnergyByActivity = Record<Activity, number>;

export interface Phase {
  type: "vacuum" | "mop";
  start: number;
  end: number;
  areaM2: number | null;
}

export interface Session {
  id: string;
  /** First departure activity (pre-wash, mop attaching) or first cleaning state. */
  start: number;
  /** Robot back on the dock for good. */
  runEnd: number;
  /** Dock post-processing finished (battery full, drying done). */
  dockEnd: number;
  inProgress: boolean;
  type: SessionType;
  map: string | null;
  durationMin: number;
  robotCleaningTimeMin: number | null;
  areaM2: number | null;
  phases: Phase[];
  batteryStart: number | null;
  batteryEnd: number | null;
  /** Sum of all battery drops during the run (handles mid-job recharging). */
  batteryUsedPct: number | null;
  chargeMinutes: number | null;
  /**
   * Charging was interrupted (the dock had no power, or the robot reported a charging problem):
   * the charging time says nothing about the battery and is left out of what is learned.
   */
  chargeInterrupted: boolean;
  mopWashes: number;
  binEmptyings: number;
  interruptions: number;
  errors: string[];
  dryingMinutes: number | null;
  /** Energy (Wh) by activity between start and dockEnd; null without power/energy data. */
  energyWh: (EnergyByActivity & { total: number }) | null;
}

export interface DayBucket {
  /** Local date YYYY-MM-DD in the configured time zone. */
  date: string;
  /** Unix time the bucket starts (local midnight, or the range start). */
  start: number;
  sessions: number;
  cleaningMin: number;
  areaM2: number;
  energyWh: number | null;
  /** Energy by activity (Wh); null without a power sensor. */
  activityWh: EnergyByActivity | null;
  standbyW: number | null;
}

export interface TypeSummary {
  sessions: number;
  cleaningMin: number;
  areaM2: number;
  energyWh: number | null;
  /** m² per hour of cleaning. */
  speedM2PerH: number | null;
  whPerM2: number | null;
  whPerSession: number | null;
  batteryPctPerM2: number | null;
}

export interface StatsResult {
  /** Entities the Vacuum Stats integration uses, by role (integration data only). */
  entities?: Partial<Record<Role, string>>;
  range: { start: number; end: number };
  sessions: Session[];
  /** Energy by activity over the whole range (Wh), scaled to the energy counter when available. */
  energyWh: (EnergyByActivity & { total: number }) | null;
  /** Total from the energy counter (Wh), if an energy sensor is given. */
  counterWh: number | null;
  /** Power integral before scaling (Wh), if a power sensor is given. */
  powerIntegralWh: number | null;
  /** Time spent in each activity (hours). */
  activityHours: Record<Activity, number>;
  /** Time-weighted mean power in standby (W). */
  standbyW: number | null;
  /** Learned charging energy per battery percent (Wh/%). */
  chargeWhPerPct: number | null;
  /** Learned charging time per battery percent (min/%). */
  chargeMinPerPct: number | null;
  byType: Partial<Record<SessionType, TypeSummary>>;
  days: DayBucket[];
  /** Only when `options.timeline` is given. */
  timeline?: TimelineData;
}
