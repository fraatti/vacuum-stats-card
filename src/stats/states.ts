/**
 * State vocabularies. Roborock status values come from the core `roborock`
 * integration (sensor.<name>_status); vacuum states are Home Assistant's
 * generic `vacuum` entity states, used for other brands.
 */

/** Roborock statuses that mean the robot is cleaning. */
export function isCleaningStatus(s: string | null): boolean {
  if (!s) return false;
  return (
    s === "cleaning" ||
    s === "manual_mode" ||
    s.endsWith("_cleaning") // zoned_, segment_, spot_, room_… cleaning
  );
}

/** Roborock statuses that mean the robot sits on the dock. */
export const DOCKED_STATUSES = new Set(["charging", "charging_complete", "charging_problem"]);

/** Dock work done right before leaving (belongs to the following session). */
export const PREP_STATUSES = new Set([
  "washing_the_mop",
  "attaching_the_mop",
  "detaching_the_mop",
  "emptying_the_bin",
]);

export const INTERRUPTION_STATUSES = new Set(["paused", "charger_disconnected", "error"]);

export const MOP_WASH_STATUS = "washing_the_mop";
export const BIN_EMPTY_STATUS = "emptying_the_bin";

/** Generic vacuum entity states. */
export const VACUUM_CLEANING = "cleaning";
export const VACUUM_DOCKED = "docked";

export const NO_ERROR_VALUES = new Set(["none", "ok", "no_error", "unknown", "unavailable"]);
