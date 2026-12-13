import type { HomeAssistant } from "../ha";
import type { HistoryInput, Role, StatePoint } from "../stats";

interface MinimalState {
  s: string;
  lu: number;
}

/** Fetch recorder history for the given role → entity map. */
export async function fetchHistory(
  hass: HomeAssistant,
  roles: Partial<Record<Role, string>>,
  start: Date,
  end: Date,
): Promise<{ input: HistoryInput; firstTime: number | null }> {
  const ids = [...new Set(Object.values(roles).filter((x): x is string => !!x))];
  const res = await hass.callWS<Record<string, MinimalState[]>>({
    type: "history/history_during_period",
    start_time: start.toISOString(),
    end_time: end.toISOString(),
    entity_ids: ids,
    minimal_response: true,
    no_attributes: true,
    significant_changes_only: false,
  });
  const byId: Record<string, StatePoint[]> = {};
  let firstTime: number | null = null;
  for (const [id, list] of Object.entries(res ?? {})) {
    byId[id] = list.map((x) => [x.lu, x.s]);
    // When the recorder has older data, the first point is the state at `start`.
    const t = list[0]?.lu;
    if (t != null && (firstTime == null || t < firstTime)) firstTime = t;
  }
  const input: HistoryInput = {};
  for (const [role, id] of Object.entries(roles) as [Role, string][]) {
    if (id && byId[id]) input[role] = byId[id];
  }
  return { input, firstTime };
}
