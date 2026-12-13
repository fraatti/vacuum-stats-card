import type { Localize } from "../localize/localize";

export class Formatter {
  constructor(
    private readonly lang: string,
    private readonly timeZone: string,
    private readonly t: Localize,
  ) {}

  num(x: number, digits = 0): string {
    return new Intl.NumberFormat(this.lang, {
      maximumFractionDigits: digits,
      minimumFractionDigits: digits,
    }).format(x);
  }

  /** Energy with a sensible unit: Wh below 1 kWh, kWh above. */
  energy(wh: number): string {
    if (Math.abs(wh) >= 1000) return `${this.num(wh / 1000, wh >= 10000 ? 1 : 2)} ${this.t("unit.kwh")}`;
    return `${this.num(wh, wh < 10 ? 1 : 0)} ${this.t("unit.wh")}`;
  }

  power(w: number): string {
    return `${this.num(w, 1)} ${this.t("unit.w")}`;
  }

  area(m2: number): string {
    return `${this.num(m2, m2 < 100 ? 1 : 0)} ${this.t("unit.m2")}`;
  }

  /** Minutes as "45 min" or "2 h 05 min"; totals of many hours as "16,7 h". */
  duration(min: number, total = false): string {
    if (total && min >= 600) return `${this.num(min / 60, 1)} ${this.t("unit.h")}`;
    const whole = Math.round(min);
    if (whole < 60) return `${this.num(whole)} ${this.t("unit.min")}`;
    const h = Math.floor(whole / 60);
    const m = whole - h * 60;
    return `${h} ${this.t("unit.h")} ${String(m).padStart(2, "0")} ${this.t("unit.min")}`;
  }

  dateTime(unix: number): string {
    return new Intl.DateTimeFormat(this.lang, {
      timeZone: this.timeZone,
      weekday: "short",
      day: "numeric",
      month: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(unix * 1000));
  }

  date(unix: number): string {
    return new Intl.DateTimeFormat(this.lang, {
      timeZone: this.timeZone,
      day: "numeric",
      month: "numeric",
      year: "numeric",
    }).format(new Date(unix * 1000));
  }

  /** Label for a day ("12.12.") or month ("joulu", with the year in January or when asked) bucket key. */
  bucketLabel(key: string, month: boolean, withYear = false): string {
    const [y, m, d] = key.split("-").map(Number) as [number, number, number | undefined];
    const date = new Date(Date.UTC(y, m - 1, d ?? 1, 12));
    if (!month) {
      return new Intl.DateTimeFormat(this.lang, { day: "numeric", month: "numeric", timeZone: "UTC" }).format(date);
    }
    const label = new Intl.DateTimeFormat(this.lang, { month: "short", timeZone: "UTC" }).format(date);
    return withYear || m === 1 ? `${label} ${String(y).slice(2)}` : label;
  }
}
