import { describe, expect, it } from "vitest";
import { discoverRoles } from "../src/data/discovery";
import { buildView } from "../src/data/view";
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
