import { describe, expect, it } from "vitest";
import { discoverRoles } from "../src/data/discovery";
import { buildView, periodRange } from "../src/data/view";
import type { HomeAssistant } from "../src/ha";
import { computeStats, localDate } from "../src/stats";
import { loadFixture, SAROS20_ROLES as R, toInput } from "./fixture";

const fx = loadFixture();
const tz = fx.time_zone;
const end = Date.parse(fx.range.end) / 1000;
const result = computeStats(toInput(fx), { timeZone: tz, end });
const today = localDate(end, tz);

describe("period view", () => {
  it("7 days: 7 day buckets, the last 5 cleanings", () => {
    const v = buildView(result, "7d", today);
    expect(v.buckets).toHaveLength(7);
    expect(v.buckets.at(-1)!.key).toBe("2027-01-31");
    expect(v.kpi.sessions).toBe(5);
    expect(v.sessions[0]!.start).toBeGreaterThan(v.sessions[1]!.start); // newest first
    expect(v.kpi.areaM2).toBeCloseTo(188, 0);
  });

  it("12 months: month buckets that add up to the whole energy", () => {
    const v = buildView(result, "12m", today);
    expect(v.granularity).toBe("month");
    expect(v.buckets.map((b) => b.key)).toEqual(["2027-01"]);
    const total = v.buckets.reduce((a, b) => a + (b.energyWh ?? 0), 0);
    expect(total).toBeCloseTo(result.energyWh!.total, 0);
    expect(v.kpi.sessions).toBe(14);
  });

  it("going back: the previous 7 days, and the two weeks add up to 14 days", () => {
    const now = buildView(result, "7d", today);
    const prev = buildView(result, "7d", today, 1);
    expect(prev.range).toEqual({ first: "2027-01-18", last: "2027-01-24" });
    expect(prev.buckets.map((b) => b.key)).toEqual(["2027-01-18", "2027-01-19", "2027-01-20", "2027-01-21", "2027-01-22", "2027-01-23", "2027-01-24"]);
    const both = buildView(result, "30d", today);
    const inTwoWeeks = both.sessions.filter((s) => s.start >= Date.parse("2027-01-18T00:00:00+02:00") / 1000).length;
    expect(now.kpi.sessions + prev.kpi.sessions).toBe(inTwoWeeks);
    expect(now.hasEarlier).toBe(true);
    // The data starts on 10 January: nothing before the third week back.
    expect(buildView(result, "7d", today, 2).hasEarlier).toBe(true);
    expect(buildView(result, "7d", today, 3).hasEarlier).toBe(false);
    expect(buildView(result, "30d", today).hasEarlier).toBe(false);
  });

  it("period ranges: days, months and years back", () => {
    expect(periodRange("30d", "2027-03-01", 1)).toEqual({ first: "2027-01-01", last: "2027-01-30" });
    expect(periodRange("12m", "2027-03-15")).toEqual({ first: "2026-04-01", last: "2027-03-15" });
    expect(periodRange("12m", "2027-03-15", 1)).toEqual({ first: "2025-04-01", last: "2026-03-31" });
    expect(periodRange("all", "2027-03-15", 0, "2026-11-01")).toEqual({ first: "2026-11-01", last: "2027-03-15" });
  });

  it("energy split is sorted and standby comes first", () => {
    const v = buildView(result, "30d", today);
    expect(v.energySplit![0]!.activity).toBe("standby");
  });
});

describe("entity discovery", () => {
  const states = Object.fromEntries(
    Object.keys(fx.states).map((id) => [
      id,
      { entity_id: id, state: "", attributes: { device_class: fx.states && id.endsWith("_battery") ? "battery" : undefined }, last_changed: "", last_updated: "" },
    ]),
  );

  it("finds the Roborock entities by name when the registry is not available", () => {
    const hass = { states, config: { time_zone: tz }, callWS: async () => ({}) } as unknown as HomeAssistant;
    const found = discoverRoles(hass, R.vacuum);
    expect(found).toEqual({
      status: R.status,
      battery: R.battery,
      area: R.area,
      cleaningTime: R.cleaningTime,
      mopAttached: R.mopAttached,
      cleaningMode: R.cleaningMode,
      drying: R.drying,
      map: R.map,
      error: R.error,
    });
  });

  it("prefers registry translation keys on the vacuum's devices (renamed entities)", () => {
    const hass = {
      states: {
        "vacuum.robbie": { entity_id: "vacuum.robbie", state: "docked", attributes: {}, last_changed: "", last_updated: "" },
        "sensor.what_it_is_doing": { entity_id: "sensor.what_it_is_doing", state: "charging", attributes: {}, last_changed: "", last_updated: "" },
        "sensor.dock_drying": { entity_id: "sensor.dock_drying", state: "0", attributes: {}, last_changed: "", last_updated: "" },
      },
      entities: {
        "vacuum.robbie": { entity_id: "vacuum.robbie", device_id: "r" },
        "sensor.what_it_is_doing": { entity_id: "sensor.what_it_is_doing", device_id: "r", translation_key: "status" },
        "sensor.dock_drying": { entity_id: "sensor.dock_drying", device_id: "d", translation_key: "mop_drying_remaining_time" },
      },
      devices: { r: { id: "r" }, d: { id: "d", via_device_id: "r" } },
      config: { time_zone: tz },
      callWS: async () => ({}),
    } as unknown as HomeAssistant;
    expect(discoverRoles(hass, "vacuum.robbie")).toEqual({
      status: "sensor.what_it_is_doing",
      drying: "sensor.dock_drying",
    });
  });
});
