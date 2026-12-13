import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { computeStats, type HistoryInput, type StatePoint } from "../src/stats";
import { loadFixture, SAROS20_ROLES as R, toInput } from "./fixture";

const fx = loadFixture();
const tz = fx.time_zone;
const full = computeStats(toInput(fx), { timeZone: tz });
const local = (t: number) =>
  new Date(t * 1000).toLocaleString("sv-SE", { timeZone: tz }).slice(0, 16); // "2027-01-14 17:13"

/** Results of the manual analysis done before the code existed (Wh per session). */
const MANUAL_SESSION_WH = [19, 234, 234, 231, 91, 24, 18, 199, 218, 48, 33, 26, 63, 180];

describe("Saros 20 reference data – full Roborock inputs", () => {
  it("finds the 14 sessions with the right types", () => {
    expect(full.sessions).toHaveLength(14);
    expect(full.sessions.every((s) => !s.inProgress)).toBe(true);
    expect(full.sessions.map((s) => s.type)).toEqual([
      "vacuum",
      "vacuum_then_mop",
      "vacuum_then_mop",
      "vacuum_then_mop",
      "vacuum",
      "vacuum",
      "vacuum",
      "vacuum_then_mop",
      "vacuum_then_mop",
      "vacuum",
      "vacuum",
      "vacuum",
      "vacuum",
      "mop",
    ]);
  });

  it("energy total equals the Shelly counter and the power integral is within 0.5 %", () => {
    expect(full.counterWh).toBeCloseTo(3823, 0);
    expect(full.energyWh!.total).toBeCloseTo(full.counterWh!, 0);
    const diff = Math.abs(full.powerIntegralWh! - full.counterWh!) / full.counterWh!;
    expect(diff).toBeLessThan(0.005);
  });

  it("standby power is 4.6 W and about half of all energy", () => {
    expect(full.standbyW!).toBeGreaterThan(4.5);
    expect(full.standbyW!).toBeLessThan(4.7);
    expect(full.energyWh!.standby / full.energyWh!.total).toBeGreaterThan(0.5);
  });

  it("session energies match the manual analysis (±5 Wh)", () => {
    full.sessions.forEach((s, i) => {
      expect(Math.abs(s.energyWh!.total - MANUAL_SESSION_WH[i]!)).toBeLessThanOrEqual(5);
    });
  });

  it("mop sessions are 180–235 Wh, vacuum-only sessions under 100 Wh", () => {
    for (const s of full.sessions) {
      if (s.type === "vacuum") expect(s.energyWh!.total).toBeLessThan(100);
      else {
        expect(s.energyWh!.total).toBeGreaterThan(175);
        expect(s.energyWh!.total).toBeLessThan(235);
        expect(s.dryingMinutes).toBeGreaterThanOrEqual(179);
      }
    }
  });

  it("vacuum-then-mop area is the sum of both parts (2027-01-14: 33.7 + 27.1)", () => {
    const s = full.sessions.find((x) => local(x.start).startsWith("2027-01-14"))!;
    expect(s.phases.map((p) => [p.type, p.areaM2])).toEqual([
      ["vacuum", 33.7],
      ["mop", 27.1],
    ]);
    expect(s.areaM2).toBeCloseTo(60.8, 1);
  });

  it("session areas add up to the robot's own lifetime area counter", () => {
    const total = fx.states[R.vacuum.replace("vacuum.", "sensor.") + "_total_cleaning_area"]!;
    const valid = total.filter(([, s]) => Number.isFinite(+s));
    const at = (t: number) => {
      let v = +valid[0]![1]; // first reading if the series starts a moment after t
      for (const [x, s] of valid) if (x <= t) v = +s;
      return v;
    };
    const robot = at(full.range.end) - at(full.range.start);
    const ours = full.sessions.reduce((a, s) => a + (s.areaM2 ?? 0), 0);
    expect(Math.abs(ours - robot)).toBeLessThan(1);
  });

  it("battery and charging figures are plausible", () => {
    for (const s of full.sessions) {
      expect(s.batteryStart).toBe(100);
      expect(s.batteryUsedPct!).toBeGreaterThan(0);
      expect(s.chargeMinutes!).toBeGreaterThan(0);
    }
    expect(full.chargeWhPerPct!).toBeGreaterThan(1.1);
    expect(full.chargeWhPerPct!).toBeLessThan(1.4);
  });

  it("day buckets add up to the total", () => {
    const sum = full.days.reduce((a, d) => a + (d.energyWh ?? 0), 0);
    expect(sum).toBeCloseTo(full.energyWh!.total, 0);
    expect(full.days.reduce((a, d) => a + d.sessions, 0)).toBe(14);
    const d29 = full.days.find((d) => d.date === "2027-01-17")!;
    expect(d29.sessions).toBe(2);
    expect(d29.areaM2).toBeCloseTo(114.3, 1);
  });

  it("matches the golden results shared with the Python integration", () => {
    const path = fileURLToPath(new URL("./golden/saros20_expected.json", import.meta.url));
    const golden = JSON.parse(readFileSync(path, "utf8"));
    expect(JSON.parse(JSON.stringify(full))).toEqual(golden);
  });
});

describe("other brands – generic vacuum entity", () => {
  const pick = (roles: Partial<typeof R>) => computeStats(toInput(fx, roles), { timeZone: tz });

  it("vacuum entity alone gives sessions and times, no energy", () => {
    const r = pick({ vacuum: R.vacuum });
    expect(r.sessions).toHaveLength(14);
    expect(r.sessions.every((s) => s.type === "unknown" && s.energyWh === null)).toBe(true);
    expect(r.energyWh).toBeNull();
  });

  it("vacuum + energy counter: session energies within 6 % or 4 Wh of the full result", () => {
    const r = pick({ vacuum: R.vacuum, energy: R.energy });
    r.sessions.forEach((s, i) => {
      const ref = full.sessions[i]!.energyWh!.total;
      expect(Math.abs(s.energyWh!.total - ref)).toBeLessThanOrEqual(Math.max(4, ref * 0.06));
    });
    expect(r.standbyW!).toBeGreaterThan(4.3);
    expect(r.standbyW!).toBeLessThan(5.2);
  });

  it("vacuum + power: session energies within 6 % or 4 Wh of the full result", () => {
    const r = pick({ vacuum: R.vacuum, power: R.power });
    r.sessions.forEach((s, i) => {
      const ref = full.sessions[i]!.energyWh!.total;
      expect(Math.abs(s.energyWh!.total - ref)).toBeLessThanOrEqual(Math.max(4, ref * 0.06));
    });
  });
});

describe("synthetic cases", () => {
  const T0 = 1_800_000_000;
  const series = (...pts: [number, string][]): StatePoint[] => pts.map(([m, s]) => [T0 + m * 60, s]);

  it("a mid-job return shorter than the merge gap stays in one session; prep washing extends the start", () => {
    const input: HistoryInput = {
      status: series(
        [0, "charging"],
        [10, "washing_the_mop"],
        [13, "charging"],
        [13.01, "segment_cleaning"],
        [40, "returning_home"],
        [42, "charging"],
        [50, "segment_cleaning"], // back out after 8 min → same session
        [90, "returning_home"],
        [92, "charging"],
        [300, "charging"],
      ),
      area: series([0, "12"], [14, "0"], [39, "20"], [51, "21"], [89, "35"]),
    };
    const r = computeStats(input);
    expect(r.sessions).toHaveLength(1);
    const s = r.sessions[0]!;
    expect(s.start).toBe(T0 + 10 * 60);
    expect(s.runEnd).toBe(T0 + 92 * 60);
    expect(s.mopWashes).toBe(1);
    expect(s.areaM2).toBe(35); // the old 12 m² before the reset is not counted
  });

  it("a session still running at the end of the data is marked in progress", () => {
    const r = computeStats({ vacuum: series([0, "docked"], [5, "cleaning"], [20, "cleaning"]) });
    expect(r.sessions).toHaveLength(1);
    expect(r.sessions[0]!.inProgress).toBe(true);
  });

  it("needs a vacuum or status history", () => {
    expect(() => computeStats({ power: series([0, "5"]) })).toThrow();
  });
});
