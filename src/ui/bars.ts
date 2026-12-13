import { html, nothing, type TemplateResult } from "lit";

export interface BarSeries {
  key: string;
  label: string;
  color: string;
  values: number[];
}

export interface BarChartOptions {
  labels: string[];
  series: BarSeries[];
  format: (v: number) => string;
  /** Tooltip for bar i. */
  tooltip: (i: number) => string;
  /** Show every n-th x label. */
  labelEvery?: number;
  /** Makes the columns clickable. */
  onSelect?: (i: number) => void;
  /** Column drawn as selected. */
  selected?: number;
}

function niceMax(x: number): number {
  if (x <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(x));
  const n = x / p;
  const step = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((s) => n <= s + 1e-9) ?? 10;
  return step * p;
}

/** Stacked column chart in plain HTML: responsive, theme-coloured axis, a tooltip per column. */
export function barChart(o: BarChartOptions): TemplateResult {
  const n = o.labels.length;
  const totals = o.labels.map((_, i) => o.series.reduce((a, s) => a + (s.values[i] ?? 0), 0));
  const max = niceMax(Math.max(0, ...totals));
  const every = o.labelEvery ?? Math.max(1, Math.ceil(n / 8));
  return html`
    <div class="bars ${o.onSelect ? "clickable" : ""} ${o.selected != null && o.selected >= 0 ? "has-sel" : ""}" role="img" aria-label=${o.series.map((s) => s.label).join(", ")}>
      <div class="bars-axis">
        <span>${o.format(max)}</span><span>${o.format(max / 2)}</span><span>0</span>
      </div>
      <div class="bars-plot">
        <div class="grid" style="top:0"></div>
        <div class="grid" style="top:50%"></div>
        <div class="grid base" style="top:100%"></div>
        ${o.labels.map(
          (_, i) => html`<div
            class="col ${i === o.selected ? "sel" : ""}"
            title=${o.tooltip(i)}
            @click=${o.onSelect ? () => o.onSelect!(i) : nothing}
          >
            <div class="stack" style="height:${(totals[i]! / max) * 100}%">
              ${o.series.map((s) => {
                const v = s.values[i] ?? 0;
                if (v <= 0) return nothing;
                return html`<div class="seg" style="flex:${v};background:${s.color}"></div>`;
              })}
            </div>
          </div>`,
        )}
      </div>
      <div class="bars-x">
        ${o.labels.map((l, i) => html`<span>${(n - 1 - i) % every === 0 ? l : ""}</span>`)}
      </div>
    </div>
  `;
}

/** Horizontal bars with value labels. */
export function hBars(
  rows: { label: string; value: number; color: string; text: string }[],
): TemplateResult {
  const max = Math.max(1e-9, ...rows.map((r) => r.value));
  return html`<div class="hbars">
    ${rows.map(
      (r) => html`<div class="hrow">
        <span class="hlabel"><i style="background:${r.color}"></i>${r.label}</span>
        <span class="htrack"><span class="hfill" style="width:${(r.value / max) * 100}%;background:${r.color}"></span></span>
        <span class="hval">${r.text}</span>
      </div>`,
    )}
  </div>`;
}

/** A small line chart of a value over time, with points; tooltips per point. */
export function trendChart(
  pts: { x: number; y: number }[],
  formatY: (y: number) => string,
  formatX: (x: number) => string,
  line = true,
): TemplateResult {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  const pad = (hi - lo) * 0.15 || hi * 0.1 || 1;
  const y0 = Math.max(0, lo - pad);
  const y1 = hi + pad;
  const px = (x: number) => (x1 === x0 ? 50 : ((x - x0) / (x1 - x0)) * 100);
  const py = (y: number) => 100 - ((y - y0) / (y1 - y0)) * 100;
  const path = pts.map((p) => `${px(p.x).toFixed(2)},${py(p.y).toFixed(2)}`).join(" ");
  return html`<div class="tchart ${line ? "" : "sparse"}" role="img" aria-label=${`${formatY(ys[0]!)} → ${formatY(ys[ys.length - 1]!)}`}>
    <span class="tscale top">${formatY(y1)}</span><span class="tscale bottom">${formatY(y0)}</span>
    ${line
      ? html`<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polyline points=${path} fill="none" stroke="var(--vs-accent)" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"></polyline>
        </svg>`
      : nothing}
    ${pts.map(
      (p) => html`<span class="tdot" style="left:${px(p.x)}%;top:${py(p.y)}%" title=${`${formatX(p.x)}: ${formatY(p.y)}`}></span>`,
    )}
  </div>`;
}
