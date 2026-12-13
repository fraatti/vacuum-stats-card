import type { HomeAssistant } from "../ha";
import type { Role } from "../stats";

/** Roles found on the vacuum's own device (and its dock). Energy/power come from the config. */
export const DEVICE_ROLES = [
  "status",
  "battery",
  "area",
  "cleaningTime",
  "mopAttached",
  "cleaningMode",
  "drying",
  "map",
  "error",
] as const satisfies readonly Role[];
export type DeviceRole = (typeof DEVICE_ROLES)[number];

interface Matcher {
  domain: string;
  /** Translation keys used by the Roborock core integration. */
  keys: string[];
  /** Entity id endings to fall back on. */
  suffixes: string[];
  deviceClass?: string;
}

const MATCHERS: Record<DeviceRole, Matcher> = {
  status: { domain: "sensor", keys: ["status"], suffixes: ["_status"] },
  battery: { domain: "sensor", keys: ["battery"], suffixes: ["_battery"], deviceClass: "battery" },
  area: { domain: "sensor", keys: ["cleaning_area"], suffixes: ["_cleaning_area"] },
  cleaningTime: { domain: "sensor", keys: ["cleaning_time"], suffixes: ["_cleaning_time"] },
  mopAttached: { domain: "binary_sensor", keys: ["mop_attached"], suffixes: ["_mop_attached"] },
  cleaningMode: { domain: "select", keys: ["cleaning_mode"], suffixes: ["_cleaning_mode"] },
  drying: {
    domain: "sensor",
    keys: ["mop_drying_remaining_time"],
    suffixes: ["_mop_drying_remaining_time"],
  },
  map: { domain: "select", keys: ["selected_map"], suffixes: ["_selected_map"] },
  error: { domain: "sensor", keys: ["vacuum_error"], suffixes: ["_vacuum_error"] },
};

const domainOf = (id: string) => id.slice(0, id.indexOf("."));

/** Entity ids that belong to the vacuum: same device, devices connected via it (dock), or same name prefix. */
function candidates(hass: HomeAssistant, vacuum: string): string[] {
  const out = new Set<string>();
  const dev = hass.entities?.[vacuum]?.device_id;
  if (dev && hass.entities) {
    const devices = new Set([dev]);
    for (const d of Object.values(hass.devices ?? {})) if (d.via_device_id === dev) devices.add(d.id);
    for (const e of Object.values(hass.entities)) {
      if (e.device_id && devices.has(e.device_id)) out.add(e.entity_id);
    }
  }
  const prefix = vacuum.slice(vacuum.indexOf(".") + 1);
  for (const id of Object.keys(hass.states)) {
    const obj = id.slice(id.indexOf(".") + 1);
    if (obj.startsWith(prefix + "_")) out.add(id);
  }
  return [...out].sort();
}

export function discoverRoles(hass: HomeAssistant, vacuum: string): Partial<Record<DeviceRole, string>> {
  const found: Partial<Record<DeviceRole, string>> = {};
  const ids = candidates(hass, vacuum);
  for (const role of DEVICE_ROLES) {
    const m = MATCHERS[role];
    const inDomain = ids.filter((id) => domainOf(id) === m.domain);
    const byKey = inDomain.find((id) => {
      const k = hass.entities?.[id]?.translation_key;
      return k != null && m.keys.includes(k);
    });
    const byClass = m.deviceClass
      ? inDomain.find((id) => hass.states[id]?.attributes.device_class === m.deviceClass)
      : undefined;
    const bySuffix = inDomain.find(
      (id) => m.suffixes.some((s) => id.endsWith(s)) && !id.includes("_total_"),
    );
    const hit = byKey ?? byClass ?? bySuffix;
    if (hit) found[role] = hit;
  }
  return found;
}
