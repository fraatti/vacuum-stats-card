/** Tests for the review findings (one block per finding). */
import { describe, expect, it } from "vitest";
import { buildView } from "../src/data/view";
import { localizer } from "../src/localize/localize";
import { computeStats } from "../src/stats";
import { counterIncrease, parseNumber, Timeline } from "../src/stats/timeline";
import { Formatter } from "../src/ui/format";
import { at, basicSession, resumedSession, T0 } from "./cases";
import { loadFixture, toInput } from "./fixture";

describe("R2 energy counter: a small dip is a glitch, a big drop a reset", () => {
  const inc = (...values: string[]) =>
    counterIncrease(new Timeline(at(...values.map((v, i) => [i, v] as [number, string])), parseNumber), T0 - 1, T0 + 1e6);

  it("12.345 → 12.344 → 12.350 adds 0.005, not 12.35", () => {
    expect(inc("12.345", "12.344", "12.350")).toBeCloseTo(0.005, 6);
  });
  it("a drop to near zero is a reset and counts from zero", () => {
    expect(inc("100", "101", "0.5", "2")).toBeCloseTo(1 + 2, 6);
  });
});

describe("R1 battery that never reaches 100 %", () => {
  it("99 % counts as full: dock part ends, standby is detected", () => {
    const r = computeStats(basicSession(100, "99"));
    const s = r.sessions[0]!;
    expect(s.inProgress).toBe(false);
    expect(s.chargeMinutes).toBe(50);
    expect(s.dockEnd).toBe(T0 + 105 * 60);
    expect(s.energyWh!.total).toBeGreaterThan(20);
    expect(r.standbyW).toBeCloseTo(4, 0);
  });
  it("gives the same session as a robot that reaches 100 %", () => {
    const a = computeStats(basicSession(100, "99")).sessions[0]!;
    const b = computeStats(basicSession(100, "100")).sessions[0]!;
    expect(a.energyWh!.total).toBeCloseTo(b.energyWh!.total, 1);
  });
});

describe("R3 power sensor unavailable while the counter works", () => {
  it("the gap's energy comes from the counter as unknown", () => {
    const input = basicSession();
    input.power = at([0, "4"], [10, "0"], [50, "unavailable"], [100, "4"], [300, "4"]);
    const r = computeStats(input);
    expect(r.energyWh!.total).toBeCloseTo(r.counterWh!, 1);
    expect(r.energyWh!.unknown).toBeCloseTo(25, 0); // 1.0007 → 1.0257 kWh while power was missing
    expect(r.sessions[0]!.energyWh!.unknown).toBeCloseTo(25, 0);
  });
  it("a power sensor that never reported is ignored and the counter is used", () => {
    const input = basicSession();
    input.power = at([0, "unavailable"]);
    const r = computeStats(input);
    expect(r.energyWh!.total).toBeCloseTo(39, 0);
  });
});

describe("R4 units are normalised", () => {
  const ref = computeStats(basicSession());
  it("an energy counter in Wh and power in kW give the same energy", () => {
    const input = basicSession();
    input.energy = input.energy!.map(([t, v]) => [t, String(Number(v) * 1000)]);
    input.power = input.power!.map(([t, v]) => [t, String(Number(v) / 1000)]);
    const r = computeStats(input, { units: { energy: "Wh", power: "kW" } });
    expect(r.energyWh!.total).toBeCloseTo(ref.energyWh!.total, 6);
    expect(r.standbyW).toBeCloseTo(ref.standbyW!, 6);
  });
  it("area in ft² and robot cleaning time in seconds are converted", () => {
    const r = computeStats(
      {
        status: at([0, "charging"], [10, "cleaning"], [40, "charging"], [200, "charging"]),
        area: at([0, "0"], [39, "107.64"]),
        cleaningTime: at([0, "0"], [39, "1800"]),
      },
      { units: { area: "ft²", cleaningTime: "s" } },
    );
    expect(r.sessions[0]!.areaM2).toBeCloseTo(10, 1);
    expect(r.sessions[0]!.robotCleaningTimeMin).toBe(30);
  });
});

describe("repeated reports of the same status count once", () => {
  it("washing_the_mop reported twice in a row is one wash", () => {
    const r = computeStats({
      status: at(
        [0, "charging"],
        [10, "washing_the_mop"],
        [11, "washing_the_mop"],
        [13, "segment_cleaning"],
        [40, "charging"],
        [200, "charging"],
      ),
    });
    expect(r.sessions[0]!.mopWashes).toBe(1);
  });
});

describe("B1 a return to the dock followed by more cleaning within 30 min", () => {
  it("is one session with both parts", () => {
    const r = computeStats(resumedSession());
    expect(r.sessions).toHaveLength(1);
    const s = r.sessions[0]!;
    expect(s.durationMin).toBe(87);
    expect(s.areaM2).toBe(35); // the robot keeps counting through the break (no reset)
  });
});

describe("card formatting and periods", () => {
  const f = new Formatter("fi", "Europe/Helsinki", localizer("fi"));
  it("durations round to whole minutes before splitting (no '1 h 60 min')", () => {
    expect(f.duration(119.6)).toBe("2 h 00 min");
    expect(f.duration(59.6)).toBe("1 h 00 min");
    expect(f.duration(44.4)).toBe("44 min");
  });
  it("month labels carry the year in January and when asked", () => {
    expect(f.bucketLabel("2026-12", true)).not.toMatch(/26/);
    expect(f.bucketLabel("2027-01", true)).toMatch(/27$/);
    expect(f.bucketLabel("2026-12", true, true)).toMatch(/26$/);
  });

  const fx = loadFixture();
  const end = Date.parse(fx.range.end) / 1000;
  const result = computeStats(toInput(fx), { timeZone: fx.time_zone, end });
  it("12 months: this month and the 11 before it, never 13 buckets", () => {
    // Pretend the data covered two years by shifting "today": buckets stay ≤ 12.
    const v = buildView(result, "12m", "2027-11-13");
    expect(v.buckets.length).toBeLessThanOrEqual(12);
    expect(v.buckets[0]!.key >= "2026-12").toBe(true);
  });
  it("all: every day, in months", () => {
    const v = buildView(result, "all", "2027-01-31");
    expect(v.granularity).toBe("month");
    expect(v.kpi.sessions).toBe(14);
  });
});

describe("power cuts and a dock without power", () => {
  const fx = loadFixture();
  const base = toInput(fx);
  const H = (d: string, h: number, m = 0) =>
    Date.parse(`${d}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+02:00`) / 1000;
  const clone = () => JSON.parse(JSON.stringify(base)) as typeof base;
  const full = computeStats(base, { timeZone: fx.time_zone });

  it("a power cut that also stopped Home Assistant: the last reading is not carried through the gap", () => {
    // No data at all 18–21 on 30 Jan while the dock was drying the mop at ~50 W.
    const a = H("2027-01-30", 18);
    const b = H("2027-01-30", 21);
    const inp = clone();
    for (const k of Object.keys(inp) as (keyof typeof inp)[]) inp[k] = inp[k]!.filter((p) => p[0] < a || p[0] >= b);
    // The counter after the cut continues from where it stopped (the dock had no power).
    const before = [...base.energy!].reverse().find((p) => p[0] < a)![1];
    const firstAfter = base.energy!.find((p) => p[0] >= b)![1];
    const drop = Number(firstAfter) - Number(before);
    inp.energy = inp.energy!.map((p) => (p[0] >= b ? ([p[0], String(Number(p[1]) - drop)] as [number, string]) : p));
    const r = computeStats(inp, { timeZone: fx.time_zone, timeline: { start: H("2027-01-30", 0), end: H("2027-01-31", 0) } });
    // Totals follow the counter, standby elsewhere is unchanged, the gap shows as no data.
    expect(r.energyWh!.total).toBeCloseTo(r.counterWh!, 0);
    expect(r.standbyW!).toBeCloseTo(full.standbyW!, 1);
    const day = r.days.find((d) => d.date === "2027-01-30")!;
    expect(day.activityWh!.drying).toBeLessThan(full.days.find((d) => d.date === "2027-01-30")!.activityWh!.drying);
    const bin = (h: number) => r.timeline!.power![(h * 60) / 5];
    expect(bin(19)).toBeNull();
    expect(bin(17)).not.toBeNull();
  });

  it("charging while the dock has no power is flagged and left out of what is learned", () => {
    // Dock switched off right after the morning vacuuming on 30 Jan, back on at 15.00.
    const a = H("2027-01-30", 11, 15);
    const b = H("2027-01-30", 15);
    const inp = clone();
    const cut = (role: "power" | "status", pts: [number, string][]) => {
      const s = inp[role]!;
      const at = [...s].reverse().find((p) => p[0] <= b)!;
      inp[role] = [...s.filter((p) => p[0] < a), ...pts, [b, at[1]], ...s.filter((p) => p[0] > b)];
    };
    cut("power", [[a, "0"]]);
    cut("status", [[a, "charging"]]);
    const r = computeStats(inp, { timeZone: fx.time_zone });
    const s = r.sessions.find((x) => x.start > H("2027-01-30", 8) && x.start < H("2027-01-30", 10))!;
    expect(s.chargeInterrupted).toBe(true);
    expect(r.sessions.filter((x) => x.chargeInterrupted)).toHaveLength(1);
    // Learned as if that cleaning had not happened.
    const others = full.sessions
      .filter((x) => x.id !== s.id && (x.batteryUsedPct ?? 0) >= 10 && x.chargeMinutes != null)
      .map((x) => x.chargeMinutes! / x.batteryUsedPct!)
      .sort((p, q) => p - q);
    const m = others.length >> 1;
    const expected = others.length % 2 ? others[m]! : (others[m - 1]! + others[m]!) / 2;
    expect(r.chargeMinPerPct).toBeCloseTo(expected, 2);
    expect(full.sessions.every((x) => !x.chargeInterrupted)).toBe(true);
  });
});
