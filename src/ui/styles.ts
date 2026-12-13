import { css } from "lit";

export const cardStyles = css`
  :host {
    --vs-muted: var(--secondary-text-color, #727272);
    --vs-divider: var(--divider-color, rgba(0, 0, 0, 0.12));
    --vs-tile: color-mix(in srgb, var(--primary-text-color, #212121) 5%, transparent);
    --vs-accent: var(--primary-color, #03a9f4);
    display: block;
  }
  ha-card {
    padding: 16px;
    overflow: hidden;
    container: vs-card / inline-size;
  }
  /* Narrow card: everything in one column. */
  .body {
    display: block;
  }
  .column {
    min-width: 0;
  }
  .header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 12px;
  }
  .title-wrap {
    min-width: 0;
  }
  .now {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 6px;
    margin: 2px 0 0 32px;
    font-size: 0.875rem;
    color: var(--secondary-text-color);
  }
  .now i {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex: none;
  }
  .now i.active {
    animation: vs-pulse 2s ease-in-out infinite;
  }
  @keyframes vs-pulse {
    50% {
      opacity: 0.35;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .now i.active {
      animation: none;
    }
  }
  .now-error {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--error-color, #db4437);
  }
  .now-error ha-icon {
    --mdc-icon-size: 16px;
  }
  .header-ctl {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    justify-content: flex-end;
  }
  .period-nav .range {
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .period-nav .range:disabled {
    opacity: 1;
  }
  .title {
    font-size: 1.25rem;
    font-weight: 500;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .chips {
    display: inline-flex;
    border: 1px solid var(--vs-divider);
    border-radius: 16px;
    overflow: hidden;
  }
  .chips button {
    font: inherit;
    font-size: 0.875rem;
    padding: 4px 10px;
    border: 0;
    background: none;
    color: var(--primary-text-color);
    cursor: pointer;
  }
  .chips button + button {
    border-left: 1px solid var(--vs-divider);
  }
  .chips button[aria-pressed="true"] {
    background: var(--vs-accent);
    color: var(--text-primary-color, #fff);
  }
  section {
    margin-top: 16px;
  }
  h3 {
    font-size: 1rem;
    font-weight: 500;
    margin: 0 0 8px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .kpis {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
    gap: 8px;
  }
  .kpi {
    background: var(--vs-tile);
    border-radius: 8px;
    padding: 8px 10px;
    min-width: 0;
  }
  .kpi .label {
    font-size: 0.75rem;
    color: var(--vs-muted);
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .kpi .value {
    font-size: 1.25rem;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  ha-icon {
    --mdc-icon-size: 16px;
  }
  .title ha-icon {
    --mdc-icon-size: 22px;
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    font-size: 0.75rem;
    color: var(--vs-muted);
    margin-top: 6px;
  }
  .legend i,
  .hlabel i {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 2px;
    margin-right: 4px;
    vertical-align: -1px;
  }
  .bars {
    display: grid;
    grid-template-columns: auto 1fr;
    grid-template-rows: 140px auto;
    column-gap: 6px;
  }
  .bars-axis {
    min-width: 3.2em;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    font-size: 0.75rem;
    color: var(--vs-muted);
    text-align: right;
    font-variant-numeric: tabular-nums;
    margin: -0.45em 0;
  }
  .bars-plot {
    position: relative;
    display: flex;
    align-items: flex-end;
    gap: 2px;
  }
  .grid {
    position: absolute;
    left: 0;
    right: 0;
    border-top: 1px solid var(--vs-divider);
  }
  .grid.base {
    border-top-color: var(--vs-muted);
    opacity: 0.6;
  }
  .col {
    flex: 1;
    height: 100%;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    position: relative;
    z-index: 1;
    min-width: 0;
  }
  .col:hover .stack {
    filter: brightness(1.15);
  }
  .stack {
    width: 100%;
    max-width: 22px;
    display: flex;
    flex-direction: column-reverse;
    gap: 1px;
  }
  .seg {
    min-height: 1px;
  }
  .stack .seg:last-child {
    border-radius: 3px 3px 0 0;
  }
  .bars-x {
    grid-column: 2;
    display: flex;
    gap: 2px;
    font-size: 0.75rem;
    color: var(--vs-muted);
    margin-top: 4px;
  }
  .bars-x span {
    flex: 1;
    text-align: center;
    white-space: nowrap;
    overflow: visible;
    min-width: 0;
  }
  .bars-x span:first-child {
    text-align: left;
  }
  .bars-x span:last-child {
    text-align: right;
  }
  .sessions {
    display: flex;
    flex-direction: column;
  }
  .srow {
    display: grid;
    grid-template-columns: 22px minmax(0, 1fr) 5.6em 4.6em 4.2em;
    gap: 10px;
    align-items: center;
    padding: 8px 2px;
    border-top: 1px solid var(--vs-divider);
    cursor: pointer;
    font-size: 0.875rem;
    font-variant-numeric: tabular-nums;
    background: none;
    border-left: 0;
    border-right: 0;
    border-bottom: 0;
    color: inherit;
    font-family: inherit;
    text-align: left;
    width: 100%;
  }
  .srow .when {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .srow .type {
    font-size: 0.75rem;
    color: var(--vs-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .srow .num {
    text-align: right;
    white-space: nowrap;
  }
  .badge {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: #fff;
  }
  .badge ha-icon {
    --mdc-icon-size: 14px;
  }
  .details {
    padding: 4px 0 12px 32px;
    font-size: 0.875rem;
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 3px 12px;
  }
  .details dt {
    color: var(--vs-muted);
  }
  .details dd {
    margin: 0;
    font-variant-numeric: tabular-nums;
  }
  .details .split {
    grid-column: 1 / -1;
    margin-top: 6px;
  }
  .more {
    font: inherit;
    font-size: 0.875rem;
    margin-top: 6px;
    background: none;
    border: 0;
    color: var(--vs-accent);
    cursor: pointer;
    padding: 4px 0;
    align-self: flex-start;
  }
  .hbars {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .hrow {
    display: grid;
    grid-template-columns: minmax(110px, 38%) 1fr auto;
    gap: 8px;
    align-items: center;
    font-size: 0.875rem;
  }
  .hlabel {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .htrack {
    height: 12px;
    border-radius: 0 4px 4px 0;
    overflow: hidden;
  }
  .hfill {
    display: block;
    height: 100%;
    border-radius: 0 4px 4px 0;
    min-width: 2px;
  }
  .hval {
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    color: var(--secondary-text-color);
  }
  .table-wrap {
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.875rem;
    font-variant-numeric: tabular-nums;
  }
  th {
    font-weight: 500;
    color: var(--vs-muted);
    text-align: right;
    padding: 4px;
    white-space: nowrap;
  }
  th:first-child,
  td:first-child {
    text-align: left;
  }
  td:first-child {
    white-space: normal;
  }
  td {
    text-align: right;
    padding: 5px 4px;
    border-top: 1px solid var(--vs-divider);
    white-space: nowrap;
  }
  .learned {
    margin-top: 8px;
    font-size: 0.875rem;
    color: var(--vs-muted);
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 2px 12px;
  }
  .learned b {
    font-weight: 500;
    color: var(--primary-text-color);
    font-variant-numeric: tabular-nums;
  }
  .trends {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 12px;
  }
  .trend {
    background: var(--vs-tile);
    border-radius: 8px;
    padding: 8px 10px;
  }
  .trend-head {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    font-size: 0.875rem;
    color: var(--vs-muted);
  }
  .trend-head b {
    color: var(--primary-text-color);
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .trend-foot {
    font-size: 0.75rem;
    color: var(--vs-muted);
  }
  .tchart {
    position: relative;
    height: 56px;
    margin: 8px 5.4em 8px 4px;
  }
  .tchart svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
  }
  .tdot {
    position: absolute;
    width: 7px;
    height: 7px;
    margin: -3.5px 0 0 -3.5px;
    border-radius: 50%;
    background: var(--vs-accent);
    border: 1.5px solid var(--card-background-color, #fff);
  }
  .bars.clickable .col {
    cursor: pointer;
  }
  /* The selected day stays in full colour, the others fade back; a mark under the axis. */
  .bars.has-sel .col:not(.sel) .stack {
    opacity: 0.35;
    transition: opacity 0.15s;
  }
  .bars.has-sel .col:not(.sel):hover .stack {
    opacity: 0.7;
  }
  .dark .bars.has-sel .col:not(.sel) .stack {
    opacity: 0.45;
  }
  .chips button:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .more.link {
    grid-column: 1 / -1;
    justify-self: start;
  }
  .tl {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    column-gap: 6px;
  }
  .tl-sessions {
    position: relative;
    height: 26px;
  }
  .tl-sess {
    position: absolute;
    bottom: 4px;
    height: 7px;
    display: flex;
    min-width: 3px;
  }
  .tl-run {
    height: 100%;
    border-radius: 3px 0 0 3px;
  }
  .tl-dock {
    flex: 1;
    height: 100%;
    opacity: 0.35;
    border-radius: 0 3px 3px 0;
  }
  .tl-sess-label {
    position: absolute;
    top: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 0.75rem;
    line-height: 1.2;
    color: var(--vs-muted);
    white-space: nowrap;
  }
  .tl-plot {
    position: relative;
    height: 150px;
    cursor: crosshair;
    touch-action: pan-y;
  }
  .tl-band {
    position: absolute;
    top: 0;
    bottom: 0;
  }
  .tl-band.hatched {
    background: repeating-linear-gradient(
      135deg,
      color-mix(in srgb, #9c9b93 40%, transparent) 0 2px,
      transparent 2px 6px
    );
  }
  .type-cell {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--secondary-text-color);
  }
  .type-cell ha-icon {
    flex: none;
  }
  .tscale {
    position: absolute;
    right: -5.2em;
    width: 4.9em;
    white-space: nowrap;
    text-align: right;
    font-size: 0.75rem;
    line-height: 1;
    color: var(--vs-muted);
    font-variant-numeric: tabular-nums;
  }
  .tscale.top {
    top: -0.4em;
  }
  .tscale.bottom {
    bottom: -0.4em;
  }
  .tchart.sparse .tdot {
    opacity: 0.55;
  }
  @media (pointer: coarse) {
    .chips button {
      min-height: 32px;
      padding: 6px 12px;
    }
  }
  .tl-plot svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
  }
  .tl-peak {
    position: absolute;
    top: 1px;
    display: flex;
    align-items: flex-start;
    gap: 2px;
    margin-left: -4px;
    font-size: 0.75rem;
    line-height: 1;
    color: var(--vs-muted);
    white-space: nowrap;
    pointer-events: none;
    font-variant-numeric: tabular-nums;
  }
  .tl-peak i,
  .legend i.tri {
    width: 0;
    height: 0;
    border-left: 4px solid transparent;
    border-right: 4px solid transparent;
    border-top: 6px solid var(--primary-text-color);
    border-radius: 0;
    background: none;
  }
  .legend i.tri {
    vertical-align: 1px;
  }
  .legend i.line {
    height: 2px;
    width: 14px;
    background: var(--primary-text-color);
    vertical-align: 3px;
  }
  .tl-cursor {
    position: absolute;
    top: 0;
    bottom: 0;
    border-left: 1px dashed var(--vs-muted);
    pointer-events: none;
  }
  .tl-x {
    position: relative;
    height: 1.3em;
    margin-top: 4px;
    font-size: 0.75rem;
    color: var(--vs-muted);
  }
  .tl-x span {
    position: absolute;
    transform: translateX(-50%);
    white-space: nowrap;
  }
  .tl-readout {
    position: absolute;
    top: 4px;
    left: 6px;
    z-index: 2;
    padding: 2px 8px;
    border-radius: 6px;
    background: var(--card-background-color, #fff);
    box-shadow: 0 0 0 1px var(--vs-divider);
    font-size: 0.75rem;
    color: var(--primary-text-color);
    white-space: nowrap;
    pointer-events: none;
    font-variant-numeric: tabular-nums;
  }
  .note {
    margin-top: 16px;
    font-size: 0.75rem;
    color: var(--vs-muted);
  }
  .note a {
    color: var(--vs-accent);
    white-space: nowrap;
  }
  .status {
    padding: 24px 0;
    color: var(--vs-muted);
    text-align: center;
  }
  .warning {
    color: var(--error-color, #db4437);
  }
  @container vs-card (max-width: 500px) {
    .tl-sess-label .opt {
      display: none;
    }
  }
  /* Wide card (desktop, panel view or a wide section): side-by-side columns. */
  .panel-tabs {
    display: none;
  }
  @container vs-card (min-width: 720px) {
    /* Wide card: everything on one screen. Charts and cleanings left; the timeline and the
       energy / efficiency / battery tabs right. */
    .body {
      display: grid;
      column-gap: 28px;
      align-items: start;
    }
    .body.cols-2 {
      grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
    }
    section {
      margin-top: 12px;
    }
    .kpis {
      grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
      gap: 8px;
    }
    .kpi {
      padding: 6px 10px;
    }
    .kpi .value {
      font-size: 1.125rem;
    }
    .header {
      margin-bottom: 8px;
    }
    .bars {
      grid-template-rows: 150px auto;
    }
    .srow {
      padding: 5px 2px;
    }
    .tl-plot {
      height: 140px;
    }
    ha-card {
      padding: 12px 16px;
    }
    .legend {
      gap: 2px 10px;
      margin-top: 4px;
    }
    .tchart {
      height: 44px;
    }
    td {
      padding: 3px 4px;
    }
    .panel-tabs {
      display: inline-flex;
      margin-top: 14px;
    }
    .panels[data-panel="energy"] .panel:not(.p-energy),
    .panels[data-panel="metrics"] .panel:not(.p-metrics),
    .panels[data-panel="battery"] .panel:not(.p-battery) {
      display: none;
    }
    .panel > section {
      margin-top: 10px;
    }
    .panel > section > h3:first-child {
      display: none;
    }
    .trends {
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    }
  }
`;
