import {
  BIN_EMPTY_STATUS,
  DOCKED_STATUSES,
  INTERRUPTION_STATUSES,
  isCleaningStatus,
  MOP_WASH_STATUS,
  NO_ERROR_VALUES,
  PREP_STATUSES,
  VACUUM_CLEANING,
  VACUUM_DOCKED,
} from "./states";
import { areaFactor, energyFactor, powerFactor, timeFactor } from "./units";
import {
  counterIncrease,
  localDate,
  parseNumber,
  parseOnOff,
  parseString,
  Timeline,
} from "./timeline";
import {
  ACTIVITIES,
  type Activity,
  type DayBucket,
  type EnergyByActivity,
  type HistoryInput,
  type Phase,
  type Session,
  type SessionType,
  type StatsOptions,
  type StatsResult,
  type TimelineData,
  type TypeSummary,
} from "./types";

const DEFAULTS = {
  mergeGapS: 30 * 60,
  minMopPhaseS: 3 * 60,
  maxDockPartS: 8 * 3600,
  standbyThresholdW: 10,
  timeZone: "UTC",
};

/** Short dock statuses (e.g. a 1 s "charging" between prep steps) are skipped when looking back. */
const PREP_GAP_S = 120;
/** A prep block must be this close to the first cleaning state. */
const PREP_WINDOW_S = 30 * 60;
/** Area/time sensors may update a little after the robot docks. */
const AREA_TAIL_S = 10 * 60;
/** Margin added to the dock part once charging and drying are done. */
const DOCK_TAIL_S = 5 * 60;
/** A reading this high (W), and at least PEAK_RATIO times its bin's mean, is kept as a peak. */
const PEAK_MIN_W = 300;
const PEAK_RATIO = 3;
/** A constant power reading lasting this long is checked against the energy counter (s). */
const STALE_CHECK_S = 20 * 60;
/** ...and dropped (treated as a gap) when they disagree by more than this (Wh) and half. */
const STALE_MIN_WH = 10;
/** Dock power below this (W), or no reading, while charging means the dock had no power. */
const NO_POWER_W = 1;
/** For at least this long (s) in total, charging counts as interrupted. */
const NO_POWER_S = 5 * 60;
/** Shorter pauses are the robot's own momentary stops, not interruptions. */
const MIN_INTERRUPTION_S = 30;
/** Area drops smaller than this are noise, not a reset. */
const RESET_EPS = 0.5;

interface Slice {
  a: number;
  b: number;
  activity: Activity;
  w: number | null;
}

interface Timelines {
  vacuum: Timeline<string>;
  status: Timeline<string>;
  battery: Timeline<number>;
  area: Timeline<number>;
  cleaningTime: Timeline<number>;
  mopAttached: Timeline<boolean>;
  cleaningMode: Timeline<string>;
  drying: Timeline<number>;
  map: Timeline<string>;
  error: Timeline<string>;
  power: Timeline<number>;
  energy: Timeline<number>;
}

const emptyEnergy = (): EnergyByActivity =>
  Object.fromEntries(ACTIVITIES.map((a) => [a, 0])) as EnergyByActivity;

const round = (x: number, d = 1) => Math.round(x * 10 ** d) / 10 ** d;

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export function computeStats(input: HistoryInput, options: StatsOptions = {}): StatsResult {
  const opt = { ...DEFAULTS, ...options };
  const scaled = (f: number) => (s: string) => {
    const n = parseNumber(s);
    return n == null ? null : n * f;
  };
  const u = options.units ?? {};
  const tl: Timelines = {
    vacuum: new Timeline(input.vacuum, parseString),
    status: new Timeline(input.status, parseString),
    battery: new Timeline(input.battery, parseNumber),
    area: new Timeline(input.area, scaled(areaFactor(u.area))),
    cleaningTime: new Timeline(input.cleaningTime, scaled(timeFactor(u.cleaningTime))),
    mopAttached: new Timeline(input.mopAttached, parseOnOff),
    cleaningMode: new Timeline(input.cleaningMode, parseString),
    drying: new Timeline(input.drying, parseNumber),
    map: new Timeline(input.map, parseString),
    error: new Timeline(input.error, parseString),
    power: new Timeline(input.power, scaled(powerFactor(u.power))),
    energy: new Timeline(input.energy, scaled(energyFactor(u.energy))),
  };
  if (tl.status.empty && tl.vacuum.empty) {
    throw new Error("computeStats needs a vacuum or status history");
  }

  const driver = tl.status.empty ? tl.vacuum : tl.status;
  // Some robots never report 100 %: the highest level seen (≥ 90 %) counts as full.
  let maxBattery = -Infinity;
  for (const v of tl.battery.v) if (v != null && v > maxBattery) maxBattery = v;
  const fullLevel = maxBattery >= 90 ? Math.min(100, maxBattery) : 100;
  const allTimes = Object.values(tl).flatMap((t: Timeline<unknown>) =>
    t.empty ? [] : [t.t[0]!, t.t[t.length - 1]!],
  );
  const start = opt.start ?? driver.t[0]!;
  const end = opt.end ?? Math.max(...allTimes);

  // ---------------------------------------------------------------- activities
  const classify = (t: number): Activity => {
    const dryingOn = (tl.drying.at(t) ?? 0) > 0;
    const battery = tl.battery.at(t);
    const dock = (): Activity => {
      if (battery == null) {
        if (dryingOn) return "drying";
        const w = tl.power.at(t);
        return w != null && w > opt.standbyThresholdW ? "charging" : "standby";
      }
      if (dryingOn) return battery < fullLevel ? "charging_drying" : "drying";
      return battery < fullLevel ? "charging" : "standby";
    };
    if (!tl.status.empty) {
      const s = tl.status.at(t);
      if (s == null) return "unknown";
      if (s === MOP_WASH_STATUS) return "mop_washing";
      if (s === BIN_EMPTY_STATUS) return "bin_emptying";
      if (DOCKED_STATUSES.has(s)) return dock();
      if (isCleaningStatus(s)) return "cleaning";
      return "other";
    }
    const v = tl.vacuum.at(t);
    if (v == null) return "unknown";
    if (v === VACUUM_DOCKED) return dock();
    if (v === VACUUM_CLEANING) return "cleaning";
    return "other";
  };

  const bps = new Set<number>([start, end]);
  for (const t of [tl.status, tl.vacuum, tl.battery, tl.drying, tl.power] as Timeline<unknown>[]) {
    for (const x of t.breakpoints(start, end)) bps.add(x);
  }
  const cuts = [...bps].filter((x) => x >= start && x <= end).sort((a, b) => a - b);
  const slices: Slice[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i]!;
    const b = cuts[i + 1]!;
    if (b <= a) continue;
    slices.push({ a, b, activity: classify((a + b) / 2), w: tl.power.empty ? null : tl.power.at(a) });
  }

  // A reading that stays unchanged across a recorder gap (e.g. a power cut that also stopped
  // Home Assistant) would otherwise count as hours of consumption: when the energy counter
  // disagrees, the slice becomes a gap and its energy comes from the counter.
  if (!tl.energy.empty) {
    for (const s of slices) {
      if (s.w == null || s.b - s.a < STALE_CHECK_S) continue;
      const pw = (s.w * (s.b - s.a)) / 3600;
      const cw = counterIncrease(tl.energy, s.a, s.b) * 1000;
      if (Math.abs(pw - cw) > Math.max(STALE_MIN_WH, 0.5 * Math.max(pw, cw))) s.w = null;
    }
  }

  const activityHours = Object.fromEntries(ACTIVITIES.map((a) => [a, 0])) as Record<Activity, number>;
  const rawEnergy = emptyEnergy();
  let powerIntegralWh: number | null = tl.power.empty ? null : 0;
  for (const s of slices) {
    const h = (s.b - s.a) / 3600;
    activityHours[s.activity] += h;
    if (s.w != null && powerIntegralWh != null) {
      rawEnergy[s.activity] += s.w * h;
      powerIntegralWh += s.w * h;
    }
  }

  const counterWh = tl.energy.empty ? null : counterIncrease(tl.energy, start, end) * 1000;
  // A power sensor that never reported anything counts as missing.
  const hasPower = powerIntegralWh != null && powerIntegralWh > 0;
  // Periods without a power reading: their energy comes from the counter, as "unknown".
  const gaps: [number, number][] = [];
  if (hasPower && counterWh != null) {
    for (const s of slices) {
      if (s.w != null) continue;
      const last = gaps[gaps.length - 1];
      if (last && last[1] === s.a) last[1] = s.b;
      else gaps.push([s.a, s.b]);
    }
  }
  const gapWh = (a: number, b: number): number => {
    let wh = 0;
    for (const [g0, g1] of gaps) {
      if (g1 <= a || g0 >= b) continue;
      wh += counterIncrease(tl.energy, Math.max(a, g0), Math.min(b, g1)) * 1000;
    }
    return wh;
  };
  const coveredCounterWh = counterWh != null ? counterWh - gapWh(start, end) : null;
  const scale =
    hasPower && coveredCounterWh != null && coveredCounterWh > 0 ? coveredCounterWh / powerIntegralWh! : 1;

  const energyIn = (a: number, b: number): (EnergyByActivity & { total: number }) | null => {
    if (!hasPower) {
      if (counterWh == null) return null;
      const e = emptyEnergy();
      e.unknown = counterIncrease(tl.energy, a, b) * 1000;
      return { ...e, total: e.unknown };
    }
    const e = emptyEnergy();
    for (const s of slices) {
      if (s.b <= a || s.a >= b || s.w == null) continue;
      e[s.activity] += (s.w * (Math.min(b, s.b) - Math.max(a, s.a))) / 3600;
    }
    let total = 0;
    for (const k of ACTIVITIES) {
      e[k] *= scale;
      total += e[k];
    }
    const extra = gapWh(a, b);
    e.unknown += extra;
    return { ...e, total: total + extra };
  };

  // ------------------------------------------------------------------ sessions
  const isClean = (s: string | null) =>
    tl.status.empty ? s === VACUUM_CLEANING : isCleaningStatus(s);
  const isDocked = (s: string | null) =>
    tl.status.empty ? s === VACUUM_DOCKED : s != null && DOCKED_STATUSES.has(s);

  interface Raw {
    start: number;
    cleanStart: number;
    runEnd: number;
    inProgress: boolean;
  }
  const raws: Raw[] = [];
  const dt = driver.t;
  const dv = driver.v;
  let cur: Raw | null = null;
  let lastRunEnd = -Infinity;
  for (let i = 0; i < dt.length; i++) {
    const t = dt[i]!;
    if (t < start || t > end) continue;
    const s = dv[i]!;
    if (!cur && isClean(s)) {
      let st = t;
      if (!tl.status.empty) {
        for (let j = i - 1; j >= 0; j--) {
          const tj = dt[j]!;
          const sj = dv[j]!;
          if (t - tj > PREP_WINDOW_S || tj <= lastRunEnd) break;
          const dur = dt[j + 1]! - tj;
          if (sj != null && PREP_STATUSES.has(sj)) st = tj;
          else if (!(isDocked(sj) && dur < PREP_GAP_S)) break;
        }
      }
      cur = { start: st, cleanStart: t, runEnd: end, inProgress: true };
      continue;
    }
    if (cur && isDocked(s)) {
      let resumes = false;
      for (let k = i + 1; k < dt.length && dt[k]! - t < opt.mergeGapS; k++) {
        if (isClean(dv[k]!)) {
          resumes = true;
          break;
        }
      }
      if (resumes) continue;
      cur.runEnd = t;
      cur.inProgress = false;
      raws.push(cur);
      lastRunEnd = t;
      cur = null;
    }
  }
  if (cur) raws.push(cur);

  const sessions: Session[] = raws.map((r, idx) => {
    const nextStart = raws[idx + 1]?.start ?? end;
    const run0 = r.cleanStart;
    const run1 = r.runEnd;

    // battery
    const batteryStart = tl.battery.at(run0);
    const batteryEnd = tl.battery.at(run1);
    let batteryUsed: number | null = tl.battery.empty ? null : 0;
    if (batteryUsed != null) {
      let prev = batteryStart;
      for (const [, v] of tl.battery.between(run0, run1)) {
        if (v == null) continue;
        if (prev != null && v < prev) batteryUsed += prev - v;
        prev = v;
      }
    }
    let tFull: number | null = null;
    if (!tl.battery.empty) {
      tFull =
        (batteryEnd ?? 0) >= fullLevel
          ? run1
          : tl.battery.find(run1, (v) => v != null && v >= fullLevel, Math.min(nextStart, run1 + opt.maxDockPartS));
    }

    // drying
    let dryOn: number | null = null;
    let dryOff: number | null = null;
    if (!tl.drying.empty && !r.inProgress) {
      const onAt = (tl.drying.at(run1 - 120) ?? 0) > 0 ? run1 - 120 : null;
      dryOn = onAt ?? tl.drying.find(run1 - 120, (v) => v != null && v > 0, run1 + 1800);
      if (dryOn != null) {
        dryOff = tl.drying.find(dryOn, (v) => v === 0, Math.min(nextStart, run1 + opt.maxDockPartS));
      }
    }

    const dockLimit = Math.min(nextStart, run1 + opt.maxDockPartS, end);
    // The data ends before the dock has finished (still charging or drying): not done yet.
    const openAtEnd = dockLimit === end;
    let dockEnd: number;
    let inProgress = r.inProgress;
    if (inProgress) dockEnd = end;
    else if (tl.battery.empty && tl.drying.empty) {
      // No dock telemetry (other brands): the dock part ends when consumption settles to standby.
      dockEnd = settleTime(tl, run1, dockLimit, opt.standbyThresholdW);
      if (openAtEnd && dockEnd >= end && (!tl.power.empty || !tl.energy.empty)) inProgress = true;
    } else {
      const charging = !tl.battery.empty && tFull == null;
      const drying = dryOn != null && dryOff == null;
      if (openAtEnd && (charging || drying)) {
        inProgress = true;
        dockEnd = end;
      } else {
        dockEnd = Math.min(Math.max(run1, tFull ?? run1, dryOff ?? run1) + DOCK_TAIL_S, dockLimit);
      }
    }

    // phases
    const mopIntervals: [number, number][] = [];
    if (!tl.mopAttached.empty) {
      let onSince: number | null = tl.mopAttached.at(run0) ? run0 : null;
      for (const [t, v] of tl.mopAttached.between(run0, run1)) {
        if (v && onSince == null) onSince = t;
        else if (!v && onSince != null) {
          mopIntervals.push([onSince, t]);
          onSince = null;
        }
      }
      if (onSince != null) mopIntervals.push([onSince, run1]);
    }
    const mops = mopIntervals.filter(([a, b]) => b - a >= opt.minMopPhaseS);
    const phases: Phase[] = [];
    let cursor = run0;
    for (const [a, b] of mops) {
      if (a - cursor >= 60) phases.push({ type: "vacuum", start: cursor, end: a, areaM2: null });
      phases.push({ type: "mop", start: a, end: b, areaM2: null });
      cursor = b;
    }
    if (run1 - cursor >= 60 && (phases.length || !tl.mopAttached.empty)) {
      phases.push({ type: "vacuum", start: cursor, end: run1, areaM2: null });
    }

    // counts from status
    let mopWashes = 0;
    let binEmptyings = 0;
    let interruptions = 0;
    let intStart: number | null = null;
    let prevStatus = tl.status.at(r.start - 1);
    for (const [t, s] of tl.status.between(r.start - 1, dockEnd)) {
      // Count transitions, not repeated reports of the same state.
      if (s === MOP_WASH_STATUS && prevStatus !== MOP_WASH_STATUS) mopWashes++;
      else if (s === BIN_EMPTY_STATUS && prevStatus !== BIN_EMPTY_STATUS) binEmptyings++;
      prevStatus = s;
      // error → paused → charger_disconnected is one interruption; the robot's own
      // momentary pauses (a few seconds) are not counted.
      const isInt = s != null && INTERRUPTION_STATUSES.has(s) && t > run0 && t < run1;
      if (isInt && intStart == null) intStart = t;
      else if (!isInt && intStart != null) {
        if (t - intStart >= MIN_INTERRUPTION_S) interruptions++;
        intStart = null;
      }
    }
    if (intStart != null && run1 - intStart >= MIN_INTERRUPTION_S) interruptions++;
    const errors = new Set<string>();
    const e0 = tl.error.at(run0);
    if (e0 && !NO_ERROR_VALUES.has(e0)) errors.add(e0);
    for (const [, v] of tl.error.between(run0, run1)) if (v && !NO_ERROR_VALUES.has(v)) errors.add(v);

    // type
    let type: SessionType;
    const runLen = Math.max(1, run1 - run0);
    const mopLen = mops.reduce((s, [a, b]) => s + (b - a), 0);
    if (!tl.mopAttached.empty) {
      if (!mops.length) type = "vacuum";
      else if (mopLen / runLen >= 0.9) {
        let mopT = 0;
        let bothT = 0;
        for (const [a, b] of mops) {
          const pts: [number, string | null][] = [[a, tl.cleaningMode.at(a)], ...tl.cleaningMode.between(a, b)];
          for (let k = 0; k < pts.length; k++) {
            const t0 = pts[k]![0];
            const t1 = pts[k + 1]?.[0] ?? b;
            if (pts[k]![1] === "mop") mopT += t1 - t0;
            else if (pts[k]![1] === "vac_and_mop") bothT += t1 - t0;
          }
        }
        // Without a cleaning-mode select (most Roborocks mop while vacuuming) the mop-only
        // case cannot be told apart, so the common case wins.
        type = mopT > bothT ? "mop" : "vacuum_and_mop";
      } else type = "vacuum_then_mop";
    } else if (!tl.status.empty) {
      type = mopWashes > 0 || dryOn != null ? "mop" : "vacuum";
    } else type = "unknown";

    // area and robot cleaning time: sum of peaks between resets
    const peaks = (t: Timeline<number>): { total: number; at: [number, number][] } | null => {
      if (t.empty) return null;
      const at: [number, number][] = [];
      let peak: number | null = null;
      let peakT = run0;
      let prev: number | null = null;
      for (const [time, v] of t.between(run0, run1 + AREA_TAIL_S)) {
        if (v == null) continue;
        if (prev != null && v < prev - RESET_EPS) {
          if (peak != null) at.push([peakT, peak]);
          peak = null;
        }
        if (peak == null || v >= peak) {
          peak = v;
          peakT = time;
        }
        prev = v;
      }
      if (peak != null) at.push([peakT, peak]);
      return { total: at.reduce((s, [, v]) => s + v, 0), at };
    };
    const area = peaks(tl.area);
    const ctime = peaks(tl.cleaningTime);
    if (area && phases.length) {
      for (const [t, v] of area.at) {
        const ph = phases.find((p) => t >= p.start && t <= p.end + AREA_TAIL_S) ?? phases[phases.length - 1]!;
        ph.areaM2 = round((ph.areaM2 ?? 0) + v, 1);
      }
    }

    // map: longest value during the run
    let map: string | null = null;
    if (!tl.map.empty) {
      const dur = new Map<string, number>();
      const pts: [number, string | null][] = [[run0, tl.map.at(run0)], ...tl.map.between(run0, run1)];
      for (let k = 0; k < pts.length; k++) {
        const v = pts[k]![1];
        if (v == null) continue;
        const d = (pts[k + 1]?.[0] ?? run1) - pts[k]![0];
        dur.set(v, (dur.get(v) ?? 0) + d);
      }
      map = [...dur.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null;
    }

    // Charging interrupted: a charging problem, or the dock without power while it should charge.
    const chargeTo = tFull ?? dockEnd;
    let chargeInterrupted = timeWhere(tl.status, run1, chargeTo, (v) => v === "charging_problem") > 0;
    if (!chargeInterrupted && !tl.power.empty) {
      chargeInterrupted = timeWhere(tl.power, run1, chargeTo, (v) => v == null || v < NO_POWER_W) >= NO_POWER_S;
    }

    const energy = energyIn(r.start, dockEnd);
    return {
      id: new Date(r.start * 1000).toISOString(),
      start: r.start,
      runEnd: run1,
      dockEnd,
      inProgress,
      type,
      map,
      durationMin: round((run1 - run0) / 60, 1),
      robotCleaningTimeMin: ctime ? round(ctime.total, 1) : null,
      areaM2: area ? round(area.total, 1) : null,
      phases,
      batteryStart,
      batteryEnd,
      batteryUsedPct: batteryUsed,
      chargeMinutes: tFull != null ? round((tFull - run1) / 60, 0) : null,
      chargeInterrupted,
      mopWashes,
      binEmptyings,
      interruptions,
      errors: [...errors],
      dryingMinutes: dryOn != null && dryOff != null ? round((dryOff - dryOn) / 60, 0) : null,
      energyWh: energy ? roundEnergy(energy) : null,
    } satisfies Session;
  });

  // ---------------------------------------------------------- learned values
  const whPerPct = median(
    sessions
      .filter((s) => !s.dryingMinutes && (s.batteryUsedPct ?? 0) >= 10 && s.energyWh && !s.chargeInterrupted)
      .map((s) => (s.energyWh!.total - s.energyWh!.bin_emptying - s.energyWh!.mop_washing) / s.batteryUsedPct!),
  );
  const minPerPct = median(
    sessions
      .filter((s) => (s.batteryUsedPct ?? 0) >= 10 && s.chargeMinutes != null && !s.chargeInterrupted)
      .map((s) => s.chargeMinutes! / s.batteryUsedPct!),
  );

  const totalEnergy = energyIn(start, end);
  let standbyW: number | null = null;
  if (hasPower) {
    standbyW = activityHours.standby > 0 && totalEnergy ? totalEnergy.standby / activityHours.standby : null;
  } else if (counterWh != null) {
    // Energy counter only: everything outside sessions is standby.
    const inSessions = sessions.reduce((s, x) => s + (x.energyWh?.total ?? 0), 0);
    const hoursIn = sessions.reduce((s, x) => s + (x.dockEnd - x.start) / 3600, 0);
    const hoursOut = (end - start) / 3600 - hoursIn;
    standbyW = hoursOut > 1 ? (counterWh - inSessions) / hoursOut : null;
  }

  const byType = summarizeByType(sessions);

  // --------------------------------------------------------------------- days
  const days = dayBuckets(
    start,
    end,
    opt.timeZone,
    slices,
    sessions,
    scale,
    hasPower,
    (a, b) => (counterWh != null ? counterIncrease(tl.energy, a, b) * 1000 : null),
    gapWh,
  );

  let timeline: TimelineData | undefined;
  if (opt.timeline) {
    const step = opt.timeline.step ?? 300;
    const t0 = opt.timeline.start ?? start;
    const t1 = opt.timeline.end ?? end;
    timeline = buildTimeline(slices, tl.power, hasPower, t0, t1, step);
  }

  return {
    range: { start, end },
    sessions,
    energyWh: totalEnergy ? roundEnergy(totalEnergy) : null,
    counterWh: counterWh != null ? round(counterWh, 1) : null,
    powerIntegralWh: powerIntegralWh != null ? round(powerIntegralWh, 1) : null,
    activityHours: Object.fromEntries(
      Object.entries(activityHours).map(([k, v]) => [k, round(v, 2)]),
    ) as Record<Activity, number>,
    standbyW: standbyW != null ? round(standbyW, 2) : null,
    chargeWhPerPct: whPerPct != null ? round(whPerPct, 2) : null,
    chargeMinPerPct: minPerPct != null ? round(minPerPct, 2) : null,
    byType,
    days,
    ...(timeline ? { timeline } : {}),
  };
}

/** Seconds in [a, b] during which the timeline's value satisfies `pred` (no reading = null). */
function timeWhere<T>(t: Timeline<T>, a: number, b: number, pred: (v: T | null) => boolean): number {
  if (t.empty || b <= a) return 0;
  let sum = 0;
  let cur = t.at(a);
  let ct = a;
  for (const [pt, pv] of t.between(a, b)) {
    if (pred(cur)) sum += pt - ct;
    cur = pv;
    ct = pt;
  }
  if (pred(cur)) sum += b - ct;
  return sum;
}

function buildTimeline(
  slices: Slice[],
  power: Timeline<number>,
  hasPower: boolean,
  t0: number,
  t1: number,
  step: number,
): TimelineData {
  const n = Math.max(0, Math.ceil((t1 - t0) / step));
  const bands: [number, number, Activity][] = [];
  for (const s of slices) {
    if (s.b <= t0 || s.a >= t1) continue;
    const a = Math.max(s.a, t0);
    const b = Math.min(s.b, t1);
    const last = bands[bands.length - 1];
    if (last && last[2] === s.activity && last[1] === a) last[1] = b;
    else bands.push([a, b, s.activity]);
  }
  for (const band of bands) {
    band[0] = Math.round(band[0]);
    band[1] = Math.round(band[1]);
  }
  if (!hasPower) return { start: t0, step, power: null, bands, peaks: [] };

  const wh = new Array<number>(n).fill(0);
  const cov = new Array<number>(n).fill(0);
  for (const s of slices) {
    if (s.w == null || s.b <= t0 || s.a >= t1) continue;
    let a = Math.max(s.a, t0);
    const b = Math.min(s.b, t1);
    while (a < b) {
      const i = Math.floor((a - t0) / step);
      const be = Math.min(b, t0 + (i + 1) * step);
      wh[i] = wh[i]! + s.w * (be - a);
      cov[i] = cov[i]! + (be - a);
      a = be;
    }
  }
  const mean = wh.map((x, i) => (cov[i]! >= step / 2 ? x / cov[i]! : null));
  const maxW = new Array<number>(n).fill(-Infinity);
  const maxT = new Array<number>(n).fill(0);
  for (let k = 0; k < power.length; k++) {
    const t = power.t[k]!;
    const v = power.v[k];
    if (t < t0 || t >= t1 || v == null) continue;
    const i = Math.floor((t - t0) / step);
    if (v > maxW[i]!) {
      maxW[i] = v;
      maxT[i] = t;
    }
  }
  const peaks: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const m = mean[i];
    if (m != null && maxW[i]! >= PEAK_MIN_W && maxW[i]! >= PEAK_RATIO * m) {
      peaks.push([Math.round(maxT[i]!), Math.round(maxW[i]!)]);
    }
  }
  return { start: t0, step, power: mean.map((x) => (x == null ? null : round(x, 1))), bands, peaks };
}

/** Per-type totals and efficiency figures for a list of sessions (in-progress sessions are skipped). */
export function summarizeByType(sessions: Session[]): Partial<Record<SessionType, TypeSummary>> {
  const byType: Partial<Record<SessionType, TypeSummary>> = {};
  const used: Partial<Record<SessionType, number>> = {};
  for (const s of sessions) {
    if (s.inProgress) continue;
    const g = (byType[s.type] ??= {
      sessions: 0,
      cleaningMin: 0,
      areaM2: 0,
      energyWh: s.energyWh ? 0 : null,
      speedM2PerH: null,
      whPerM2: null,
      whPerSession: null,
      batteryPctPerM2: null,
    });
    g.sessions++;
    g.cleaningMin += s.durationMin;
    g.areaM2 += s.areaM2 ?? 0;
    if (g.energyWh != null && s.energyWh) g.energyWh += s.energyWh.total;
    used[s.type] = (used[s.type] ?? 0) + (s.batteryUsedPct ?? 0);
  }
  for (const [type, g] of Object.entries(byType) as [SessionType, TypeSummary][]) {
    const u = used[type] ?? 0;
    g.cleaningMin = round(g.cleaningMin, 1);
    g.areaM2 = round(g.areaM2, 1);
    g.speedM2PerH = g.cleaningMin > 0 && g.areaM2 > 0 ? round(g.areaM2 / (g.cleaningMin / 60), 1) : null;
    g.whPerM2 = g.energyWh != null && g.areaM2 > 0 ? round(g.energyWh / g.areaM2, 2) : null;
    g.whPerSession = g.energyWh != null ? round(g.energyWh / g.sessions, 1) : null;
    g.batteryPctPerM2 = g.areaM2 > 0 && u > 0 ? round(u / g.areaM2, 2) : null;
    if (g.energyWh != null) g.energyWh = round(g.energyWh, 1);
  }
  return byType;
}

/** How long consumption must stay at standby level before the dock part counts as finished (s). */
const SETTLE_S = 10 * 60;
/** Window for estimating power from an energy counter (s). */
const COUNTER_WINDOW_S = 15 * 60;

/**
 * First time after `from` when consumption has stayed at standby level for SETTLE_S,
 * using the power sensor, or the energy counter's rate when there is no power sensor.
 */
function settleTime(tl: Timelines, from: number, limit: number, thresholdW: number): number {
  if (!tl.power.empty) {
    let candidate: number | null = (tl.power.at(from) ?? Infinity) <= thresholdW ? from : null;
    for (const [t, v] of tl.power.between(from, limit)) {
      if (candidate != null && t - candidate >= SETTLE_S) return candidate;
      const low = v != null && v <= thresholdW;
      if (low && candidate == null) candidate = t;
      else if (!low) candidate = null;
    }
    if (candidate != null && limit - candidate >= SETTLE_S) return candidate;
    return limit;
  }
  if (!tl.energy.empty) {
    for (let t = from; t + COUNTER_WINDOW_S <= limit; t += COUNTER_WINDOW_S / 3) {
      const w = (counterIncrease(tl.energy, t, t + COUNTER_WINDOW_S) * 1000) / (COUNTER_WINDOW_S / 3600);
      if (w <= thresholdW) return t;
    }
    return limit;
  }
  return Math.min(from + DOCK_TAIL_S, limit);
}

function roundEnergy(e: EnergyByActivity & { total: number }) {
  const out = { ...e };
  for (const k of Object.keys(out) as (keyof typeof out)[]) out[k] = round(out[k], 1);
  return out;
}

/** Offset of a time zone from UTC at a given instant, in seconds. */
function tzOffset(time: number, timeZone: string): number {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(time * 1000));
  const g = (k: string) => Number(p.find((x) => x.type === k)?.value);
  const asUtc = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second")) / 1000;
  return asUtc - Math.floor(time);
}

/** Unix time of local midnight starting the given local date. */
export function localMidnight(date: string, timeZone: string): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const guess = Date.UTC(y, m - 1, d) / 1000;
  let t = guess - tzOffset(guess, timeZone);
  t = guess - tzOffset(t, timeZone);
  return t;
}

function dayBuckets(
  start: number,
  end: number,
  timeZone: string,
  slices: Slice[],
  sessions: Session[],
  scale: number,
  hasPower: boolean,
  counterWh: (a: number, b: number) => number | null,
  gapWh: (a: number, b: number) => number,
): DayBucket[] {
  const out: DayBucket[] = [];
  let date = localDate(start, timeZone);
  let a = start;
  while (a < end) {
    const [y, m, d] = date.split("-").map(Number) as [number, number, number];
    const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
    const b = Math.min(end, localMidnight(next, timeZone));
    let wh = 0;
    let standbyWh = 0;
    let standbyH = 0;
    const act = emptyEnergy();
    for (const s of slices) {
      if (s.b <= a || s.a >= b || s.w == null) continue;
      const h = (Math.min(b, s.b) - Math.max(a, s.a)) / 3600;
      wh += s.w * h * scale;
      act[s.activity] += s.w * h * scale;
      if (s.activity === "standby") {
        standbyWh += s.w * h * scale;
        standbyH += h;
      }
    }
    if (hasPower) {
      const extra = gapWh(a, b);
      wh += extra;
      act.unknown += extra;
    }
    const counter = hasPower ? null : counterWh(a, b);
    const daySessions = sessions.filter((s) => s.start >= a && s.start < b);
    out.push({
      date,
      start: a,
      sessions: daySessions.length,
      cleaningMin: round(daySessions.reduce((x, s) => x + s.durationMin, 0), 1),
      areaM2: round(daySessions.reduce((x, s) => x + (s.areaM2 ?? 0), 0), 1),
      energyWh: hasPower ? round(wh, 1) : counter != null ? round(counter, 1) : null,
      activityWh: hasPower
        ? (Object.fromEntries(ACTIVITIES.map((k) => [k, round(act[k], 1)])) as EnergyByActivity)
        : null,
      standbyW: standbyH > 0.5 ? round(standbyWh / standbyH, 2) : null,
    });
    a = b;
    date = next;
  }
  return out;
}
