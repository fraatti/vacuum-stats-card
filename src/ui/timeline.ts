import { html, nothing, svg, type TemplateResult } from "lit";
import type { Activity, Session, TimelineData } from "../stats";
import { ACTIVITY_COLOR, TYPE_COLOR } from "./colors";

export interface TimelineChartOptions {
  /** The day shown, unix seconds [start, end). */
  start: number;
  end: number;
  /** Timeline data already cut to the day (power bins start at `start`). */
  data: TimelineData;
  sessions: Session[];
  /** Bin under the pointer, if any. */
  hover: number | null;
  /** Time, power and activity under the pointer, shown over the chart while pointing. */
  readout: string;
  /** Tooltip telling how to read the chart. */
  hint: string;
  onHover: (bin: number | null) => void;
  activityLabel: (a: Activity) => string;
  /** Parts of a cleaning's label; the optional ones are dropped on a narrow card. */
  sessionLabel: (s: Session) => { text: string; optional?: boolean }[];
  /** Dark theme: the background colours are mixed stronger. */
  dark: boolean;
  formatPower: (w: number) => string;
  /** Label for an hour mark (0–24). */
  hourLabel: (h: number) => string;
}

/**
 * Activities drawn as a background band (standby is the plain background): the activity colour
 * mixed into the card background, stronger in a dark theme so the hues stay apart.
 */
const BAND_MIX: Partial<Record<Activity, [number, number]>> = {
  charging: [26, 38],
  charging_drying: [26, 38],
  drying: [26, 38],
  mop_washing: [40, 50],
  bin_emptying: [70, 75],
  cleaning: [22, 34],
};
const HATCHED: Activity[] = ["other", "unknown"];

function niceMax(x: number): number {
  if (x <= 20) return 20;
  const p = 10 ** Math.floor(Math.log10(x));
  const n = x / p;
  const step = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((s) => n <= s + 1e-9) ?? 10;
  return step * p;
}

/** Cut a timeline (any range, same step) to [start, end). */
export function sliceTimeline(tl: TimelineData, start: number, end: number): TimelineData | null {
  if (end <= tl.start) return null;
  const i0 = Math.round((start - tl.start) / tl.step);
  const i1 = Math.round((end - tl.start) / tl.step);
  const bands = tl.bands
    .filter(([a, b]) => b > start && a < end)
    .map(([a, b, k]) => [Math.max(a, start), Math.min(b, end), k] as [number, number, Activity]);
  if (!bands.length && !tl.power) return null;
  let power: (number | null)[] | null = null;
  if (tl.power) {
    power = [];
    for (let i = i0; i < i1; i++) power.push(i >= 0 && i < tl.power.length ? tl.power[i]! : null);
    if (power.every((x) => x == null) && !bands.length) return null;
  }
  return {
    start,
    step: tl.step,
    power,
    bands,
    peaks: tl.peaks.filter(([t]) => t >= start && t < end),
  };
}

/** The activity at a moment, from the bands. */
export function activityAt(data: TimelineData, t: number): Activity | null {
  for (const [a, b, k] of data.bands) if (t >= a && t < b) return k;
  return null;
}

/**
 * One day of power (line) over what the robot was doing (background colour), with the
 * cleanings as bars above it and the short peaks the 5-minute mean hides as markers.
 */
/** Peaks closer than this share one value label. */
const PEAK_LABEL_GAP_S = 90 * 60;

export function timelineChart(o: TimelineChartOptions): TemplateResult {
  const span = o.end - o.start;
  const pct = (t: number) => ((Math.min(Math.max(t, o.start), o.end) - o.start) / span) * 100;
  const power = o.data.power;
  const max = niceMax(Math.max(0, ...(power ?? []).map((x) => x ?? 0)));
  const y = (w: number) => 100 - (Math.min(w, max) / max) * 100;

  // Peaks close together would print their values on top of each other: only the highest
  // of each group gets a value, the others keep their marker (and the value as a tooltip).
  const labelled = new Set<number>();
  const peaks = o.data.peaks;
  for (let i = 0; i < peaks.length; ) {
    let j = i;
    let best = i;
    while (j + 1 < peaks.length && peaks[j + 1]![0] - peaks[j]![0] < PEAK_LABEL_GAP_S) {
      j++;
      if (peaks[j]![1] > peaks[best]![1]) best = j;
    }
    labelled.add(best);
    i = j + 1;
  }
  const segments: string[] = [];
  if (power) {
    let cur: string[] = [];
    power.forEach((w, i) => {
      if (w == null) {
        if (cur.length) segments.push(cur.join(" "));
        cur = [];
        return;
      }
      const x = pct(o.start + (i + 0.5) * o.data.step);
      cur.push(`${x.toFixed(3)},${y(w).toFixed(2)}`);
    });
    if (cur.length) segments.push(cur.join(" "));
  }

  const bins = power?.length ?? Math.round(span / o.data.step);
  const binAt = (e: PointerEvent): number | null => {
    const el = e.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    if (!r.width) return null;
    const i = Math.floor(((e.clientX - r.left) / r.width) * bins);
    return i >= 0 && i < bins ? i : null;
  };
  const hourStep = span > 20 * 3600 ? 3 : 1;
  const hours: number[] = [];
  for (let h = 0; h * 3600 <= span + 1; h += hourStep) hours.push(h);

  return html`<div class="tl">
    <div></div>
    <div class="tl-sessions">
      ${o.sessions.map((s, i) => {
        const left = pct(s.start);
        const run = pct(s.runEnd) - left;
        const dock = pct(s.dockEnd) - pct(s.runEnd);
        const parts = o.sessionLabel(s);
        const label = parts.map((p) => p.text).join(" · ");
        // The label gets the room up to the next cleaning; the last one may end at the right edge.
        const next = o.sessions[i + 1];
        const room = (next ? pct(next.start) : 100) - left - 1;
        const prevEnd = i > 0 ? pct(o.sessions[i - 1]!.dockEnd) + 1 : 0;
        const anchorRight = !next && room < 30;
        const labelStyle = anchorRight
          ? `right:0;max-width:${100 - prevEnd}%;text-align:right`
          : `left:${left}%;max-width:${Math.max(room, 0)}%`;
        return html`<div class="tl-sess" style="left:${left}%;width:${run + dock}%" title=${label}>
            <span class="tl-run" style="width:${(run / Math.max(run + dock, 1e-9)) * 100}%;background:${TYPE_COLOR[s.type]}"></span
            ><span class="tl-dock" style="background:${TYPE_COLOR[s.type]}"></span>
          </div>
          <span class="tl-sess-label" style=${labelStyle} title=${label}
            >${parts.map((p, i) => html`<span class=${p.optional ? "opt" : ""}>${i ? " · " : ""}${p.text}</span>`)}</span
          >`;
      })}
    </div>
    <div class="bars-axis tl-axis">
      ${power
        ? html`<span>${o.formatPower(max)}</span><span>${o.formatPower(max / 2)}</span><span>0</span>`
        : nothing}
    </div>
    <div
      class="tl-plot"
      title=${o.hover == null ? o.hint : ""}
      role="img"
      aria-label=${o.data.bands.map(([, , k]) => o.activityLabel(k)).filter((x, i, a) => a.indexOf(x) === i).join(", ")}
      @pointermove=${(e: PointerEvent) => o.onHover(binAt(e))}
      @pointerdown=${(e: PointerEvent) => o.onHover(binAt(e))}
      @pointerleave=${() => o.onHover(null)}
    >
      ${o.data.bands.map(([a, b, k]) => {
        const mix = BAND_MIX[k];
        const geo = `left:${pct(a)}%;width:max(${pct(b) - pct(a)}%, ${k === "bin_emptying" ? 2 : 0}px)`;
        if (HATCHED.includes(k)) return html`<div class="tl-band hatched" style=${geo}></div>`;
        if (mix == null) return nothing;
        const bg = `color-mix(in srgb, ${ACTIVITY_COLOR[k]} ${mix[o.dark ? 1 : 0]}%, var(--card-background-color, #fff))`;
        return html`<div class="tl-band" style="${geo};background:${bg}"></div>`;
      })}
      ${power
        ? html`<div class="grid" style="top:0"></div>
            <div class="grid" style="top:50%"></div>`
        : nothing}
      <div class="grid base" style="top:100%"></div>
      ${power
        ? html`<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            ${segments.map(
              (pts) =>
                svg`<polyline points=${pts} fill="none" stroke="var(--primary-text-color)" stroke-width="1.5" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"></polyline>`,
            )}
          </svg>`
        : nothing}
      ${o.data.peaks.map(
        ([t, w], i) => html`<span class="tl-peak" style="left:${pct(t)}%" title=${o.formatPower(w)}
          ><i></i>${labelled.has(i) ? o.formatPower(w) : nothing}</span
        >`,
      )}
      ${o.readout ? html`<div class="tl-readout">${o.readout}</div>` : nothing}
      ${o.hover != null
        ? html`<div class="tl-cursor" style="left:${pct(o.start + (o.hover + 0.5) * o.data.step)}%"></div>`
        : nothing}
    </div>
    <div></div>
    <div class="tl-x">
      ${hours.map(
        (h, i) =>
          html`<span style="left:${pct(o.start + h * 3600)}%" class=${i === 0 ? "first" : i === hours.length - 1 ? "last" : ""}
            >${o.hourLabel(h)}</span
          >`,
      )}
    </div>
  </div>`;
}
