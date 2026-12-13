import type { Activity, SessionType } from "../stats";

/**
 * Cleaning types use slate shades and are told apart by their icon: the bright hues belong to
 * the activities (charging, drying…), so one colour never means two things.
 */
export const TYPE_COLOR: Record<SessionType, string> = {
  vacuum: "#4f5b6b",
  vacuum_then_mop: "#6c7888",
  mop: "#8a96a6",
  vacuum_and_mop: "#a7b1be",
  unknown: "#c4c9cf",
};

export const TYPE_ICON: Record<SessionType, string> = {
  vacuum: "mdi:robot-vacuum",
  vacuum_then_mop: "mdi:robot-vacuum-variant",
  mop: "mdi:water-outline",
  vacuum_and_mop: "mdi:robot-vacuum-variant",
  unknown: "mdi:robot-vacuum",
};

export const ACTIVITY_COLOR: Record<Activity, string> = {
  standby: "#a8a7a0",
  charging: "#2a78d6",
  charging_drying: "#6250d6",
  drying: "#eb6834",
  mop_washing: "#1baf7a",
  bin_emptying: "#eda100",
  cleaning: "#e87ba4",
  other: "#9c9b93",
  unknown: "#9c9b93",
};

/** Colour of the non-standby part of energy bars. */
export const ACTIVE_COLOR = "#2a78d6";
export const STANDBY_COLOR = ACTIVITY_COLOR.standby;

/** CSS background for an activity: "other" and "unknown" are hatched so they never read as standby. */
export function activityFill(a: Activity): string {
  if (a === "other" || a === "unknown") {
    return `repeating-linear-gradient(135deg, ${ACTIVITY_COLOR.unknown} 0 2px, transparent 2px 5px)`;
  }
  return ACTIVITY_COLOR[a];
}
