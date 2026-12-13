import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { computeStats, type TimelineData } from "../src/stats";
import { activityAt, sliceTimeline } from "../src/ui/timeline";
import { loadFixture, toInput } from "./fixture";

const fx = loadFixture();
const golden = JSON.parse(
  readFileSync(fileURLToPath(new URL("./golden/saros20_timeline_day.json", import.meta.url)), "utf8"),
) as TimelineData;
const dayStart = Date.parse("2027-01-30T00:00:00+02:00") / 1000;

describe("timeline", () => {
  const tl = computeStats(toInput(fx), {
    timeZone: fx.time_zone,
    timeline: { start: dayStart, end: dayStart + 86400 },
  }).timeline!;

  it("matches the golden day", () => {
    expect(tl).toEqual(golden);
  });

  it("has 5-min bins covering the day and bands without gaps", () => {
    expect(tl.power).toHaveLength(288);
    expect(tl.bands[0]![0]).toBe(dayStart);
    expect(tl.bands[tl.bands.length - 1]![1]).toBe(dayStart + 86400);
    for (let i = 1; i < tl.bands.length; i++) expect(tl.bands[i]![0]).toBe(tl.bands[i - 1]![1]);
  });

  it("keeps the bin-emptying and mop-washing spikes the mean hides", () => {
    expect(tl.peaks.map((p) => p[1])).toEqual([518, 1278]);
  });

  it("mean power during mop drying is around 50 W and 0 W while the robot is away", () => {
    const at = (h: number, m: number) => tl.power![(h * 60 + m) / 5]!;
    expect(at(19, 0)).toBeGreaterThan(40);
    expect(at(19, 0)).toBeLessThan(60);
    expect(at(10, 0)).toBe(0);
  });

  it("is omitted unless asked for, and has no power without a power sensor", () => {
    expect(computeStats(toInput(fx), { timeZone: fx.time_zone }).timeline).toBeUndefined();
    const { power: _p, energy: _e, ...rest } = toInput(fx);
    const noPower = computeStats(rest, { timeline: { start: dayStart, end: dayStart + 86400 } }).timeline!;
    expect(noPower.power).toBeNull();
    expect(noPower.bands.length).toBeGreaterThan(5);
    expect(noPower.bands[noPower.bands.length - 1]![2]).toBe("drying");
  });
});

describe("sliceTimeline", () => {
  const all = computeStats(toInput(fx), { timeZone: fx.time_zone, timeline: { start: dayStart - 86400 } }).timeline!;

  it("cuts a longer timeline to one day, equal to computing that day alone", () => {
    const day = sliceTimeline(all, dayStart, dayStart + 86400)!;
    expect(day.power).toEqual(golden.power);
    expect(day.peaks).toEqual(golden.peaks);
    expect(day.bands[0]![0]).toBe(dayStart);
  });

  it("returns null for a day before the data", () => {
    expect(sliceTimeline(all, dayStart - 30 * 86400, dayStart - 29 * 86400)).toBeNull();
  });
});

describe("activityAt", () => {
  it("finds the activity of a moment", () => {
    expect(activityAt(golden, dayStart + 3 * 3600)).toBe("standby");
    expect(activityAt(golden, dayStart + 19 * 3600)).toBe("drying");
  });
});
