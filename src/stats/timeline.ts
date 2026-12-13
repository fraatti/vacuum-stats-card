import type { StatePoint } from "./types";

const INVALID = new Set(["unavailable", "unknown", "none", ""]);

export function isValid(state: string | undefined | null): state is string {
  return state != null && !INVALID.has(state);
}

/** A step-function view of a state series. */
export class Timeline<T> {
  readonly t: number[];
  readonly v: (T | null)[];

  constructor(points: StatePoint[] | undefined, parse: (s: string) => T | null) {
    const pts = points ?? [];
    this.t = pts.map((p) => p[0]);
    this.v = pts.map((p) => parse(p[1]));
  }

  get length(): number {
    return this.t.length;
  }

  get empty(): boolean {
    return this.t.length === 0;
  }

  /** Index of the last point at or before `time`, or -1. */
  indexAt(time: number): number {
    let lo = 0;
    let hi = this.t.length - 1;
    let r = -1;
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      if (this.t[m]! <= time) {
        r = m;
        lo = m + 1;
      } else hi = m - 1;
    }
    return r;
  }

  /** Value in force at `time` (null if none or invalid). */
  at(time: number): T | null {
    const i = this.indexAt(time);
    return i < 0 ? null : this.v[i]!;
  }

  /** Points with a < t <= b (changes inside the window). */
  *between(a: number, b: number): Generator<[number, T | null]> {
    let i = this.indexAt(a) + 1;
    while (i < this.t.length && this.t[i]! <= b) {
      yield [this.t[i]!, this.v[i]!];
      i++;
    }
  }

  /** First point with t > after and predicate true. */
  find(after: number, pred: (v: T | null, t: number) => boolean, before = Infinity): number | null {
    let i = this.indexAt(after) + 1;
    while (i < this.t.length && this.t[i]! <= before) {
      if (pred(this.v[i]!, this.t[i]!)) return this.t[i]!;
      i++;
    }
    return null;
  }

  /** Change times inside [a, b]. */
  breakpoints(a: number, b: number): number[] {
    const out: number[] = [];
    for (const [t] of this.between(a, b)) out.push(t);
    return out;
  }
}

export const parseNumber = (s: string): number | null => {
  if (!isValid(s)) return null;
  const n = Number.parseFloat(s);
  return Number.isFinite(n) ? n : null;
};

export const parseString = (s: string): string | null => (isValid(s) ? s : null);

export const parseOnOff = (s: string): boolean | null =>
  s === "on" ? true : s === "off" ? false : null;

/** A drop of more than this fraction is a counter reset; smaller drops are glitches. */
const RESET_DROP = 0.1;

/**
 * Sum of increases of a cumulative counter in (a, b]. A drop of more than 10 % is a
 * reset (the new value counts from zero); a smaller dip is ignored, like Home
 * Assistant's own statistics do.
 */
export function counterIncrease(tl: Timeline<number>, a: number, b: number): number {
  let prev = tl.at(a);
  let sum = 0;
  for (const [, v] of tl.between(a, b)) {
    if (v == null) continue;
    if (prev == null || v >= prev) {
      if (prev != null) sum += v - prev;
      prev = v;
    } else if (v < prev * (1 - RESET_DROP)) {
      sum += v;
      prev = v;
    }
    // else: a small dip – keep the previous reading
  }
  return sum;
}

/** Local calendar date (YYYY-MM-DD) of a unix time in a time zone. */
export function localDate(time: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(time * 1000));
  const get = (k: string) => parts.find((p) => p.type === k)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
