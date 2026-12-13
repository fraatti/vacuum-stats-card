import type { Period } from "../config";
import {
  ACTIVITIES,
  summarizeByType,
  type Activity,
  type DayBucket,
  type Session,
  type SessionType,
  type StatsResult,
  type TypeSummary,
} from "../stats";

export interface Bucket {
  /** YYYY-MM-DD (days) or YYYY-MM (months). */
  key: string;
  sessions: number;
  sessionsByType: Partial<Record<SessionType, number>>;
  cleaningMin: number;
  areaM2: number;
  energyWh: number | null;
  standbyWh: number | null;
  /** Energy by activity (Wh), when a power sensor splits it. */
  activityWh: Record<Activity, number> | null;
}

export interface ViewModel {
  granularity: "day" | "month";
  buckets: Bucket[];
  sessions: Session[];
  kpi: {
    sessions: number;
    cleaningMin: number;
    areaM2: number | null;
    energyWh: number | null;
    whPerSession: number | null;
    standbyW: number | null;
  };
  energySplit: { activity: Activity; wh: number }[] | null;
  byType: Partial<Record<SessionType, TypeSummary>>;
  chargeWhPerPct: number | null;
  chargeMinPerPct: number | null;
  hasEnergy: boolean;
  /** False when no area sensor is available. */
  hasArea: boolean;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** Local date of a session start, taken from the day bucket it falls in. */
function dayOfSession(s: Session, days: DayBucket[]): string | null {
  for (let i = days.length - 1; i >= 0; i--) if (s.start >= days[i]!.start) return days[i]!.date;
  return null;
}

export function buildView(
  result: StatsResult,
  period: Period,
  today: string,
): ViewModel {
  const allDays = result.days;
  const todayIdx = allDays.findIndex((d) => d.date === today);
  const lastIdx = todayIdx >= 0 ? todayIdx : allDays.length - 1;
  let firstIdx: number;
  if (period === "7d" || period === "30d") {
    firstIdx = Math.max(0, lastIdx - (period === "7d" ? 7 : 30) + 1);
  } else if (period === "12m") {
    // This month and the 11 before it.
    const [y, m] = today.split("-").map(Number) as [number, number];
    const first = new Date(Date.UTC(y, m - 12, 1)).toISOString().slice(0, 10);
    firstIdx = Math.max(0, allDays.findIndex((d) => d.date >= first));
  } else firstIdx = 0;
  const days = allDays.slice(firstIdx, lastIdx + 1);
  const firstDate = days[0]?.date ?? today;
  const inPeriod = new Set(days.map((d) => d.date));

  const sessions = result.sessions
    .filter((s) => {
      const d = dayOfSession(s, allDays);
      return d != null && d >= firstDate && inPeriod.has(d);
    })
    .sort((a, b) => b.start - a.start);

  const hasEnergy = result.energyWh != null;
  const granularity = period === "12m" || period === "all" ? "month" : "day";

  const bucketFor = new Map<string, Bucket>();
  const keyOf = (date: string) => (granularity === "month" ? date.slice(0, 7) : date);
  for (const d of days) {
    const k = keyOf(d.date);
    const b =
      bucketFor.get(k) ??
      ({
        key: k,
        sessions: 0,
        sessionsByType: {},
        cleaningMin: 0,
        areaM2: 0,
        energyWh: hasEnergy ? 0 : null,
        standbyWh: d.activityWh ? 0 : null,
        activityWh: d.activityWh ? (Object.fromEntries(ACTIVITIES.map((a) => [a, 0])) as Record<Activity, number>) : null,
      } satisfies Bucket);
    if (b.energyWh != null) b.energyWh += d.energyWh ?? 0;
    if (b.standbyWh != null) b.standbyWh += d.activityWh?.standby ?? 0;
    if (d.activityWh) {
      b.activityWh ??= Object.fromEntries(ACTIVITIES.map((a) => [a, 0])) as Record<Activity, number>;
      for (const a of ACTIVITIES) b.activityWh[a] += d.activityWh[a];
    }
    bucketFor.set(k, b);
  }
  for (const s of sessions) {
    const d = dayOfSession(s, allDays);
    const b = d ? bucketFor.get(keyOf(d)) : undefined;
    if (!b) continue;
    b.sessions++;
    b.sessionsByType[s.type] = (b.sessionsByType[s.type] ?? 0) + 1;
    b.cleaningMin += s.durationMin;
    b.areaM2 += s.areaM2 ?? 0;
  }

  const hasArea = result.sessions.some((s) => s.areaM2 != null);
  const finished = sessions.filter((s) => !s.inProgress);
  const sessEnergy = finished.filter((s) => s.energyWh).map((s) => s.energyWh!.total);

  let energySplit: ViewModel["energySplit"] = null;
  if (days.some((d) => d.activityWh)) {
    const acc = Object.fromEntries(ACTIVITIES.map((a) => [a, 0])) as Record<Activity, number>;
    for (const d of days) if (d.activityWh) for (const a of ACTIVITIES) acc[a] += d.activityWh[a];
    energySplit = ACTIVITIES.map((activity) => ({ activity, wh: acc[activity] }))
      .filter((x) => x.wh >= 0.5)
      .sort((a, b) => b.wh - a.wh);
  }

  return {
    granularity,
    buckets: [...bucketFor.values()],
    sessions,
    kpi: {
      sessions: sessions.length,
      cleaningMin: sum(sessions.map((s) => s.durationMin)),
      areaM2: hasArea ? sum(sessions.map((s) => s.areaM2 ?? 0)) : null,
      energyWh: hasEnergy ? sum(days.map((d) => d.energyWh ?? 0)) : null,
      whPerSession: sessEnergy.length ? sum(sessEnergy) / sessEnergy.length : null,
      standbyW: median(days.map((d) => d.standbyW).filter((x): x is number => x != null)) ?? result.standbyW,
    },
    energySplit,
    byType: summarizeByType(sessions),
    chargeWhPerPct: result.chargeWhPerPct,
    chargeMinPerPct: result.chargeMinPerPct,
    hasEnergy,
    hasArea,
  };
}
