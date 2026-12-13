// A minimal stand-in for Home Assistant's `hass` object, backed by the reference dataset.
const ROLES = {
  vacuum: "vacuum.saros_20",
  status: "sensor.saros_20_status",
  battery: "sensor.saros_20_battery",
  area: "sensor.saros_20_cleaning_area",
  cleaningTime: "sensor.saros_20_cleaning_time",
  mopAttached: "binary_sensor.saros_20_mop_attached",
  cleaningMode: "select.saros_20_cleaning_mode",
  drying: "sensor.saros_20_dock_mop_drying_remaining_time",
  map: "select.saros_20_selected_map",
  error: "sensor.saros_20_vacuum_error",
  power: "sensor.dock_plug_power",
  energy: "sensor.dock_plug_energy",
};
export async function createMockHass({ fixtureUrl, language = "en", dark = false, integrationUrl = null }) {
  const fx = await (await fetch(fixtureUrl)).json();
  const now = Date.parse(fx.range.end) / 1000;
  const meta = fx.entities ?? {};
  const states = {};
  const entities = {};
  for (const [id, pts] of Object.entries(fx.states)) {
    const last = pts[pts.length - 1];
    const m = meta[id] ?? {};
    states[id] = {
      entity_id: id,
      state: last[1],
      attributes: {
        friendly_name: m.friendly_name ?? id,
        unit_of_measurement: m.unit ?? undefined,
        device_class: m.device_class ?? undefined,
      },
      last_changed: new Date(last[0] * 1000).toISOString(),
      last_updated: new Date(last[0] * 1000).toISOString(),
    };
    const device = id.includes("_dock_") ? "dock" : id.includes("saros_20") ? "robot" : "plug";
    entities[id] = { entity_id: id, device_id: device, platform: device === "plug" ? "smart_plug" : "roborock" };
  }
  const devices = {
    robot: { id: "robot", name: "Saros 20" },
    dock: { id: "dock", name: "Saros 20 Dock", via_device_id: "robot" },
    plug: { id: "plug", name: "Dock plug" },
  };
  return {
    now,
    hass: {
      states,
      entities,
      devices,
      language,
      locale: { language },
      themes: { darkMode: dark },
      config: { time_zone: fx.time_zone },
      async callWS(msg) {
        if (msg.type === "vacuum_stats/data") {
          if (!integrationUrl) throw { code: "unknown_command", message: "Unknown command." };
          return { source: "integration", ...(await (await fetch(integrationUrl)).json()) };
        }
        if (msg.type === "vacuum_stats/timeline") {
          // The integration's stored day timeline, computed here from the same dataset.
          const { computeStats, localMidnight } = await import("../dist/stats.js");
          const input = {};
          for (const [role, id] of Object.entries(ROLES)) if (fx.states[id]) input[role] = fx.states[id];
          const start = localMidnight(msg.date, fx.time_zone);
          const r = computeStats(input, { timeZone: fx.time_zone, timeline: { start, end: start + 86400 } });
          return r.timeline ?? null;
        }
        if (msg.type !== "history/history_during_period") throw new Error(`mock: ${msg.type}`);
        const a = Date.parse(msg.start_time) / 1000;
        const b = Date.parse(msg.end_time) / 1000;
        const out = {};
        for (const id of msg.entity_ids) {
          const pts = fx.states[id];
          if (!pts) continue;
          const before = pts.filter((p) => p[0] <= a).pop();
          const inside = pts.filter((p) => p[0] > a && p[0] <= b);
          const list = (before ? [[a, before[1]]] : []).concat(inside);
          out[id] = list.map(([lu, s]) => ({ s, lu }));
        }
        return out;
      },
    },
  };
}
