/**
 * Synthetic histories for the review findings. The same cases (same numbers) are in
 * the integration's tests/test_cases.py, so both implementations are checked alike.
 */
import type { HistoryInput, StatePoint } from "../src/stats";

export const T0 = 1_800_000_000;
/** [minute, state] pairs → state points. */
export const at = (...pts: [number, string][]): StatePoint[] => pts.map(([m, s]) => [T0 + m * 60, s]);

/** A 40 min cleaning, back on the dock at minute 50, charging to full at minute 100, then standby. */
export function basicSession(fullAt = 100, top = "100"): HistoryInput {
  return {
    status: at([0, "charging"], [10, "segment_cleaning"], [48, "returning_home"], [50, "charging"], [300, "charging"]),
    battery: at([0, top], [10, top], [30, "80"], [50, "70"], [75, "85"], [fullAt, top], [300, top]),
    power: at([0, "4"], [10, "0"], [50, "30"], [fullAt, "4"], [300, "4"]),
    energy: at([0, "1.000"], [10, "1.0007"], [50, "1.0007"], [fullAt, "1.0257"], [300, "1.0390"]),
  };
}

/** The robot returns to the dock at minute 40 and goes on cleaning at minute 60 (within 30 min). */
export function resumedSession(): HistoryInput {
  return {
    status: at(
      [0, "charging"],
      [10, "segment_cleaning"],
      [38, "returning_home"],
      [40, "charging"],
      [60, "segment_cleaning"],
      [95, "returning_home"],
      [97, "charging"],
      [400, "charging"],
    ),
    battery: at([0, "100"], [40, "60"], [60, "75"], [97, "50"], [160, "100"], [400, "100"]),
    area: at([0, "5"], [11, "0"], [39, "20"], [61, "21"], [96, "35"]),
  };
}
