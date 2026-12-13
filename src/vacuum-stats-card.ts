import { html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  DEFAULT_CONFIG,
  PERIODS,
  periodDays,
  type Period,
  type Section,
  type SeriesMetric,
  type VacuumStatsCardConfig,
} from "./config";
import { discoverRoles } from "./data/discovery";
import { BIN_EMPTY_STATUS, DOCKED_STATUSES, isCleaningStatus, MOP_WASH_STATUS, NO_ERROR_VALUES } from "./stats/states";
import { fetchHistory } from "./data/history";
import { buildView, type ViewModel } from "./data/view";
import type { HomeAssistant } from "./ha";
import { languageOf, localizer, type Localize } from "./localize/localize";
import {
  ACTIVITIES,
  computeStats,
  localDate,
  localMidnight,
  type Activity,
  type Role,
  type Session,
  type StatsResult,
  type TimelineData,
  type Units,
} from "./stats";
import { barChart, hBars, trendChart } from "./ui/bars";
import { ACTIVE_COLOR, activityFill, TYPE_COLOR, TYPE_ICON } from "./ui/colors";
import { Formatter } from "./ui/format";
import { activityAt, sliceTimeline, timelineChart } from "./ui/timeline";
import { cardStyles } from "./ui/styles";
import "./editor";

type Panel = "energy" | "metrics" | "battery";

const VERSION = "0.1.0-beta.11";
/** Extra history before the period so that sessions starting just before it are complete. */
const LOOKBACK_S = 24 * 3600;
const REFRESH_MS = 10 * 60 * 1000;
/** Wait this long after the vacuum changes state before reloading history. */
const CHANGE_DEBOUNCE_MS = 60 * 1000;
/** The battery trend is shown once the cleanings span this many days. */
const TREND_MIN_DAYS = 60;

console.info(`%c VACUUM-STATS-CARD %c ${VERSION} `, "color:#fff;background:#2a78d6", "");

@customElement("vacuum-stats-card")
export class VacuumStatsCard extends LitElement {
  static override styles = cardStyles;

  @property({ attribute: false }) hass?: HomeAssistant;
  @state() private config?: VacuumStatsCardConfig;
  @state() private period: Period = DEFAULT_CONFIG.period;
  /** Periods back from the current one (integration data only). */
  @state() private offset = 0;
  @state() private metric: SeriesMetric = "energy";
  @state() private result?: StatsResult;
  @state() private firstTime: number | null = null;
  @state() private source: "history" | "integration" = "history";
  @state() private loading = false;
  @state() private error?: string;
  @state() private expanded?: string;
  @state() private showAll = false;
  /** Tab shown on a wide card under the timeline. */
  @state() private panel: Panel = "energy";
  /** Day shown on the timeline (YYYY-MM-DD); undefined = the day of the latest cleaning. */
  @state() private timelineDay?: string;
  @state() private tlHover: number | null = null;
  /** Timelines fetched from the integration, by day; "loading" while a request is out. */
  private tlCache = new Map<string, TimelineData | null | "loading">();

  private lastLoadPeriod?: Period;
  /** False once Home Assistant has told us the integration is not installed. */
  private integrationAvailable = true;
  /** Installed, but not set up for this vacuum (the card then offers to set it up). */
  @state() private integrationNotSetUp = false;
  /** Incremented on every load and config change; a load only applies its result if still current. */
  private generation = 0;
  private loadQueued = false;
  private lastVacuumChange?: string;
  private reloadTimer?: number;
  private refreshTimer?: number;

  static getConfigElement(): HTMLElement {
    return document.createElement("vacuum-stats-card-editor");
  }

  static getStubConfig(hass: HomeAssistant): Partial<VacuumStatsCardConfig> {
    const vacuum = Object.keys(hass.states).find((id) => id.startsWith("vacuum."));
    return { entity: vacuum ?? "vacuum.example" };
  }

  setConfig(config: VacuumStatsCardConfig): void {
    if (!config || typeof config !== "object") throw new Error("Invalid configuration");
    if (config.entity && !config.entity.startsWith("vacuum.")) {
      throw new Error("entity must be a vacuum entity (vacuum.…)");
    }
    const changed = JSON.stringify(config) !== JSON.stringify(this.config);
    const entityChanged = config.entity !== this.config?.entity;
    this.config = config;
    if (changed) {
      this.generation++; // results of loads started for the old config are dropped
      this.period = config.period ?? DEFAULT_CONFIG.period;
      this.offset = 0;
      this.result = undefined;
      this.error = undefined;
      this.lastLoadPeriod = undefined;
      this.loading = false;
      this.loadQueued = false;
      if (entityChanged) {
        this.integrationAvailable = true;
        this.lastVacuumChange = undefined;
        this.source = "history";
        this.expanded = undefined;
        this.timelineDay = undefined;
        this.tlCache.clear();
      }
    }
  }

  getCardSize(): number {
    return 10;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.refreshTimer = window.setInterval(() => this.load(), REFRESH_MS);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this.refreshTimer);
    window.clearTimeout(this.reloadTimer);
  }

  protected override updated(changed: PropertyValues): void {
    if (!this.hass || !this.config?.entity) return;
    if (changed.has("hass")) {
      const st = this.hass.states[this.config.entity];
      const lc = st?.last_changed;
      if (this.lastVacuumChange && lc && lc !== this.lastVacuumChange) {
        window.clearTimeout(this.reloadTimer);
        this.reloadTimer = window.setTimeout(() => this.load(), CHANGE_DEBOUNCE_MS);
      }
      this.lastVacuumChange = lc;
    }
    // The integration returns all history at once; only history mode reloads for a new period.
    const needsLoad = !this.result || this.source === "history";
    if (needsLoad && this.lastLoadPeriod !== this.period && !this.loading) void this.load();
  }

  private get now(): number {
    return (this.config?.debug_now ? Date.parse(this.config.debug_now) : Date.now()) / 1000;
  }

  private get uiLanguage(): string {
    return languageOf(this.hass?.locale?.language ?? this.hass?.language);
  }

  private get dark(): boolean {
    return !!(this.hass as { themes?: { darkMode?: boolean } } | undefined)?.themes?.darkMode;
  }

  private get timeZone(): string {
    return this.hass?.config.time_zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  }

  private roles(): Partial<Record<Role, string>> {
    const c = this.config!;
    const roles: Partial<Record<Role, string>> = {
      vacuum: c.entity,
      ...discoverRoles(this.hass!, c.entity),
    };
    if (c.energy_entity) roles.energy = c.energy_entity;
    if (c.power_entity) roles.power = c.power_entity;
    // An explicit override wins; an empty value switches the role off.
    for (const [k, v] of Object.entries(c.entities ?? {})) {
      if (v) roles[k as Role] = v;
      else delete roles[k as Role];
    }
    return roles;
  }

  /** Units of the sensors, so Wh/kWh, W/kW, m²/ft² and s/min are all understood. */
  private units(roles: Partial<Record<Role, string>>): Units {
    const unit = (id?: string) => {
      const u = id ? this.hass?.states[id]?.attributes.unit_of_measurement : undefined;
      return typeof u === "string" ? u : null;
    };
    return {
      energy: unit(roles.energy),
      power: unit(roles.power),
      area: unit(roles.area),
      cleaningTime: unit(roles.cleaningTime),
    };
  }

  /** Sessions and days kept by the Vacuum Stats integration, if it is installed for this vacuum. */
  private async loadFromIntegration(): Promise<StatsResult | null> {
    if (!this.integrationAvailable || !this.hass || !this.config) return null;
    try {
      return await this.hass.callWS<StatsResult>({ type: "vacuum_stats/data", vacuum: this.config.entity });
    } catch (e) {
      // Only "unknown_command" (not installed) is permanent. "not_found" / "not_ready" can change
      // while Home Assistant starts or the vacuum is added, so the next load asks again.
      const code = (e as { code?: string })?.code;
      if (code === "unknown_command") this.integrationAvailable = false;
      this.integrationNotSetUp = code === "not_found";
      return null;
    }
  }

  private async load(): Promise<void> {
    if (!this.hass || !this.config?.entity || !this.hass.states[this.config.entity]) return;
    if (this.loading) {
      this.loadQueued = true; // a timer and a vacuum change can overlap
      return;
    }
    const generation = ++this.generation;
    const period = this.period;
    this.loading = true;
    this.lastLoadPeriod = period;
    try {
      const fromIntegration = await this.loadFromIntegration();
      if (generation !== this.generation) return;
      if (fromIntegration) {
        this.integrationNotSetUp = false;
        this.tlCache.clear();
        this.result = fromIntegration;
        this.firstTime = fromIntegration.range.start;
        this.source = "integration";
        this.error = undefined;
        return;
      }
      const end = this.now;
      const start = end - periodDays(period) * 86400 - LOOKBACK_S;
      const roles = this.roles();
      const { input, firstTime } = await fetchHistory(this.hass, roles, new Date(start * 1000), new Date(end * 1000));
      if (generation !== this.generation) return;
      if (!input.vacuum?.length && !input.status?.length) throw new Error("no history");
      const tz = this.timeZone;
      this.result = computeStats(input, {
        timeZone: tz,
        end,
        units: this.units(roles),
        timeline: { start: localMidnight(localDate(start, tz), tz), end },
      });
      this.source = "history";
      this.firstTime = firstTime;
      this.error = undefined;
    } catch (e) {
      if (generation === this.generation) this.error = e instanceof Error ? e.message : String(e);
    } finally {
      if (generation === this.generation) this.loading = false;
      if (this.loadQueued && generation === this.generation) {
        this.loadQueued = false;
        void this.load();
      }
    }
  }

  // ------------------------------------------------------------------ render

  protected override render(): TemplateResult {
    const t = localizer(this.uiLanguage);
    const c = this.config;
    if (!c?.entity) return html`<ha-card><div class="status">${t("status.no_entity")}</div></ha-card>`;
    const st = this.hass?.states[c.entity];
    if (this.hass && !st) {
      return html`<ha-card><div class="status warning">${t("status.entity_missing", { entity: c.entity })}</div></ha-card>`;
    }
    const f = new Formatter(this.uiLanguage, this.timeZone, t);
    const title = c.title ?? st?.attributes.friendly_name ?? t("card.default_title");
    const sections = new Set<Section>(c.sections ?? DEFAULT_CONFIG.sections);
    // Only the integration keeps the history needed to go back; the recorder covers the current period.
    const offset = this.source === "integration" ? this.offset : 0;
    const view = this.result ? buildView(this.result, this.period, localDate(this.now, this.timeZone), offset) : undefined;
    let metric = this.metric;
    if (view && ((metric === "energy" && !view.hasEnergy) || (metric === "area" && !view.hasArea))) metric = "sessions";

    const maxWidth = c.max_width && c.max_width > 0 ? `max-width:${c.max_width}px;margin-inline:auto` : "";
    return html`<ha-card style=${maxWidth} class=${this.dark ? "dark" : ""}>
      <div class="header">
        <div class="title-wrap">
          <div class="title"><ha-icon icon="mdi:robot-vacuum"></ha-icon>${title}</div>
          ${st ? this.renderNow(t, f) : nothing}
        </div>
        <div class="header-ctl">
          ${view && this.source === "integration" && this.period !== "all" ? this.renderPeriodNav(view, offset, t, f) : nothing}
          <div class="chips" role="group">
            ${PERIODS.map(
              (p) => html`<button aria-pressed=${p === this.period} @click=${() => this.choosePeriod(p)}>
                ${t(`period.${p}`)}
              </button>`,
            )}
          </div>
        </div>
      </div>
      ${this.error
        ? html`<div class="status warning">${t("status.error", { message: this.error })}</div>`
        : !view
          ? html`<div class="status">${t("status.loading")}</div>`
          : this.renderBody(view, metric, sections, t, f)}
    </ha-card>`;
  }

  private rolesCache?: { entities: unknown; config: unknown; result: unknown; roles: Partial<Record<Role, string>> };

  /**
   * Roles for the live status line: what the integration uses (its settings may name the energy
   * and power sensors), else what the card finds; the card's own settings win. Discovery runs
   * again only when the entity registry, the config or the integration's data changes.
   */
  private liveRoles(): Partial<Record<Role, string>> {
    const c = this.rolesCache;
    const result = this.source === "integration" ? this.result : undefined;
    if (c && c.entities === this.hass!.entities && c.config === this.config && c.result === result) return c.roles;
    const roles = this.roles();
    const cfg = this.config!;
    for (const [role, id] of Object.entries(result?.entities ?? {}) as [Role, string][]) {
      const explicit =
        (role === "power" && cfg.power_entity) || (role === "energy" && cfg.energy_entity) || (cfg.entities && role in cfg.entities);
      if (id && !explicit) roles[role] = id;
    }
    this.rolesCache = { entities: this.hass!.entities, config: this.config, result, roles };
    return roles;
  }

  /** What the robot is doing right now: "● Cleaning · Downstairs · 64 % · 42 W". */
  private renderNow(t: Localize, f: Formatter): TemplateResult | typeof nothing {
    const hass = this.hass!;
    const roles = this.liveRoles();
    const get = (role: Role) => (roles[role] ? hass.states[roles[role]!] : undefined);
    const ok = (s?: { state: string }) => s && s.state !== "unavailable" && s.state !== "unknown";
    const num = (s?: { state: string }) => (ok(s) && Number.isFinite(Number(s!.state)) ? Number(s!.state) : null);
    const vacuum = hass.states[this.config!.entity]!;
    const status = get("status");
    const battery = num(get("battery"));
    const dryingObj = get("drying");
    let dryingMin = num(dryingObj);
    if (dryingMin != null) {
      const u = dryingObj!.attributes.unit_of_measurement;
      dryingMin = u === "s" ? dryingMin / 60 : u === "h" ? dryingMin * 60 : dryingMin;
    }
    const powerObj = get("power");
    let watts = num(powerObj);
    if (watts != null && powerObj!.attributes.unit_of_measurement === "kW") watts *= 1000;

    const docked = (): Activity => {
      const drying = (dryingMin ?? 0) > 0;
      const full = battery == null || battery >= 100;
      return drying ? (full ? "drying" : "charging_drying") : full ? "standby" : "charging";
    };
    const s = ok(status) ? status!.state : null;
    let act: Activity;
    if (s) {
      act =
        s === MOP_WASH_STATUS ? "mop_washing"
        : s === BIN_EMPTY_STATUS ? "bin_emptying"
        : DOCKED_STATUSES.has(s) && s !== "charging_problem" ? docked()
        : isCleaningStatus(s) ? "cleaning"
        : "other";
    } else if (!ok(vacuum)) act = "unknown";
    else act = vacuum.state === "docked" ? docked() : vacuum.state === "cleaning" ? "cleaning" : "other";

    // On the dock the card's own words say more than "Charging" (drying, standby…);
    // elsewhere Home Assistant's translated status is the most precise ("Returning home", "Paused").
    const shown = s ? status! : vacuum;
    const haText = () =>
      hass.formatEntityState?.(shown) ?? shown.state.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
    const onDock = ["standby", "charging", "charging_drying", "drying", "mop_washing", "bin_emptying"].includes(act);
    const parts: string[] = [onDock ? t(`activity.${act}`) : haText()];
    if ((act === "drying" || act === "charging_drying") && dryingMin) {
      parts.push(t("now.drying_left", { time: f.duration(dryingMin) }));
    }
    const map = get("map");
    if (act === "cleaning" && ok(map)) parts.push(map!.state);
    if (battery != null) parts.push(`${f.num(battery)} %`);
    if (watts != null) parts.push(f.power(watts));
    const err = get("error");
    const error = ok(err) && !NO_ERROR_VALUES.has(err!.state) ? (hass.formatEntityState?.(err!) ?? err!.state) : null;
    return html`<div class="now" title=${t("now.title")}>
      <i class=${act === "cleaning" ? "active" : ""} style="background:${activityFill(act)}"></i>
      <span>${parts.join(" · ")}</span>
      ${error ? html`<span class="now-error"><ha-icon icon="mdi:alert-circle-outline"></ha-icon>${error}</span>` : nothing}
    </div>`;
  }

  private choosePeriod(p: Period): void {
    this.period = p;
    this.offset = 0;
    this.timelineDay = undefined;
  }

  private goPeriod(offset: number): void {
    this.offset = Math.max(0, offset);
    this.timelineDay = undefined; // the timeline follows to the latest cleaning of the period shown
    this.tlHover = null;
  }

  /** ‹ 30.11.–6.12. › : earlier periods, like the day buttons of the timeline. */
  private renderPeriodNav(v: ViewModel, offset: number, t: Localize, f: Formatter): TemplateResult {
    const month = this.period === "12m";
    const thisYear = localDate(this.now, this.timeZone).slice(0, 4);
    const sameYear = v.range.first.slice(0, 4) === v.range.last.slice(0, 4);
    const label = (date: string, withYear: boolean) =>
      month
        ? f.bucketLabel(date.slice(0, 7), true, true)
        : f.bucketLabel(date, false) + (withYear ? date.slice(0, 4) : "");
    const year = !sameYear || v.range.last.slice(0, 4) !== thisYear;
    const text = `${label(v.range.first, !sameYear)}–${label(v.range.last, year)}`;
    return html`<span class="chips period-nav" role="group">
      <button aria-label=${t("period.prev")} title=${t("period.prev")} ?disabled=${!v.hasEarlier} @click=${() => this.goPeriod(offset + 1)}>‹</button>
      <button
        class="range"
        title=${offset ? t("period.current") : ""}
        ?disabled=${offset === 0}
        @click=${() => this.goPeriod(0)}
      >
        ${text}
      </button>
      <button aria-label=${t("period.next")} title=${t("period.next")} ?disabled=${offset === 0} @click=${() => this.goPeriod(offset - 1)}>›</button>
    </span>`;
  }

  /**
   * Sections are grouped into three columns. A narrow card stacks them; a wide
   * card (container queries in styles.ts) lays them out side by side.
   */
  private renderBody(
    view: ViewModel,
    metric: SeriesMetric,
    sections: Set<Section>,
    t: Localize,
    f: Formatter,
  ): TemplateResult {
    const colA = [
      sections.has("timeseries") ? this.renderSeries(view, metric, t, f) : undefined,
      sections.has("sessions") ? this.renderSessions(view, t, f) : undefined,
    ].filter((x) => x !== undefined);
    // Energy split, efficiency and battery health: stacked on a phone, tabs on a wide card.
    const panels = (
      [
        ["energy", sections.has("energy") && view.energySplit ? this.renderEnergy(view, t, f) : nothing, "energy.title"],
        ["metrics", sections.has("metrics") ? this.renderMetrics(view, t, f) : nothing, "metrics.title"],
        ["battery", sections.has("battery") ? this.renderBattery(view, t, f) : nothing, "battery.title"],
      ] as [Panel, TemplateResult | typeof nothing, string][]
    ).filter(([, r]) => r !== nothing);
    const panel = panels.some(([k]) => k === this.panel) ? this.panel : panels[0]?.[0];
    const colB = [
      sections.has("timeline") ? this.renderTimeline(view, t, f) : undefined,
      panels.length
        ? html`<div class="panels" data-panel=${panel ?? ""}>
            ${panels.length > 1
              ? html`<div class="panel-tabs chips" role="tablist">
                  ${panels.map(
                    ([k, , label]) => html`<button role="tab" aria-pressed=${k === panel} @click=${() => (this.panel = k)}>
                      ${t(label)}
                    </button>`,
                  )}
                </div>`
              : nothing}
            ${panels.map(([k, r]) => html`<div class="panel p-${k}">${r}</div>`)}
          </div>`
        : undefined,
    ].filter((x) => x !== undefined);
    const cols = [colA, colB].filter((c) => c.length);
    return html`
      ${sections.has("kpis") ? this.renderKpis(view, t, f) : nothing}
      <div class="body cols-${cols.length}">${cols.map((c) => html`<div class="column">${c}</div>`)}</div>
      ${this.renderNote(t, f)}
    `;
  }

  private renderKpis(v: ViewModel, t: Localize, f: Formatter): TemplateResult {
    const tile = (icon: string, label: string, value: string) =>
      html`<div class="kpi">
        <div class="label"><ha-icon icon=${icon}></ha-icon>${label}</div>
        <div class="value">${value}</div>
      </div>`;
    return html`<section class="kpis">
      ${tile("mdi:counter", t("kpi.sessions"), f.num(v.kpi.sessions))}
      ${tile("mdi:clock-outline", t("kpi.cleaning_time"), f.duration(v.kpi.cleaningMin, true))}
      ${v.kpi.areaM2 != null ? tile("mdi:texture-box", t("kpi.area"), f.area(v.kpi.areaM2)) : nothing}
      ${v.kpi.energyWh != null ? tile("mdi:lightning-bolt", t("kpi.energy"), f.energy(v.kpi.energyWh)) : nothing}
      ${v.kpi.whPerSession != null
        ? tile("mdi:lightning-bolt-outline", t("kpi.energy_per_session"), f.energy(v.kpi.whPerSession))
        : nothing}
      ${v.kpi.standbyW != null ? tile("mdi:power-sleep", t("kpi.standby"), f.power(v.kpi.standbyW)) : nothing}
    </section>`;
  }

  private renderSeries(v: ViewModel, metric: SeriesMetric, t: Localize, f: Formatter): TemplateResult {
    const month = v.granularity === "month";
    const labels = v.buckets.map((b, i) => f.bucketLabel(b.key, month, i === 0));
    const metrics = (["energy", "sessions", "time", "area"] as SeriesMetric[]).filter(
      (m) => (m !== "energy" || v.hasEnergy) && (m !== "area" || v.hasArea),
    );
    let chart: TemplateResult;
    let legend: TemplateResult | typeof nothing = nothing;
    const day = v.granularity === "day" && this.timelineOn;
    const selected = day ? v.buckets.findIndex((b) => b.key === this.shownDay(v)) : -1;
    // Choosing a day only changes the timeline; the page stays where it is (on a phone the
    // timeline is far below, and jumping there would hide the bars just tapped).
    const select = day ? (i: number) => this.showDay(v.buckets[i]!.key) : undefined;
    if (metric === "energy") {
      const split = v.buckets.some((b) => b.activityWh != null);
      if (split) {
        // Other and unknown are drawn together, in the order of the energy-by-activity list.
        const acts = ACTIVITIES.filter((a) => a !== "other");
        const value = (b: (typeof v.buckets)[number], a: Activity) =>
          (b.activityWh?.[a] ?? 0) + (a === "unknown" ? (b.activityWh?.other ?? 0) : 0);
        const used = acts.filter((a) => v.buckets.some((b) => value(b, a) >= 0.5));
        chart = barChart({
          labels,
          series: used.map((a) => ({
            key: a,
            label: t(`activity.${a}`),
            color: activityFill(a),
            values: v.buckets.map((b) => value(b, a)),
          })),
          format: (x) => f.energy(x),
          tooltip: (i) => {
            const b = v.buckets[i]!;
            const parts = used
              .filter((a) => value(b, a) >= 0.5)
              .map((a) => `${t(`activity.${a}`)} ${f.energy(value(b, a))}`);
            return [`${labels[i]}: ${f.energy(b.energyWh ?? 0)}`, ...parts].join("\n");
          },
          onSelect: select,
          selected,
        });
        legend = html`<div class="legend">
          ${used.map((a) => html`<span><i style="background:${activityFill(a)}"></i>${t(`activity.${a}`)}</span>`)}
        </div>`;
      } else {
        chart = barChart({
          labels,
          series: [{ key: "energy", label: t("series.energy"), color: ACTIVE_COLOR, values: v.buckets.map((b) => b.energyWh ?? 0) }],
          format: (x) => f.energy(x),
          tooltip: (i) => `${labels[i]}: ${f.energy(v.buckets[i]!.energyWh ?? 0)}`,
          onSelect: select,
          selected,
        });
      }
    } else if (metric === "sessions") {
      const types = [...new Set(v.sessions.map((s) => s.type))];
      chart = barChart({
        labels,
        series: types.map((ty) => ({
          key: ty,
          label: t(`type.${ty}`),
          color: TYPE_COLOR[ty],
          values: v.buckets.map((b) => b.sessionsByType[ty] ?? 0),
        })),
        format: (x) => f.num(x, x % 1 ? 1 : 0),
        tooltip: (i) => `${labels[i]}: ${v.buckets[i]!.sessions}`,
        onSelect: select,
        selected,
      });
      legend = html`<div class="legend">
        ${types.map((ty) => html`<span><i style="background:${TYPE_COLOR[ty]}"></i>${t(`type.${ty}`)}</span>`)}
      </div>`;
    } else {
      const isTime = metric === "time";
      const values = v.buckets.map((b) => (isTime ? b.cleaningMin : b.areaM2));
      chart = barChart({
        labels,
        series: [{ key: metric, label: t(`series.${metric}`), color: ACTIVE_COLOR, values }],
        format: (x) => (isTime ? f.duration(x, true) : f.area(x)),
        tooltip: (i) => `${labels[i]}: ${isTime ? f.duration(values[i]!) : f.area(values[i]!)}`,
        onSelect: select,
        selected,
      });
    }
    return html`<section>
      <h3>
        ${t("series.title")}
        <span class="chips" role="group">
          ${metrics.map(
            (m) => html`<button aria-pressed=${m === metric} @click=${() => (this.metric = m)}>
              ${t(`series.${m}`)}
            </button>`,
          )}
        </span>
      </h3>
      ${chart} ${legend}
    </section>`;
  }

  private renderSessions(v: ViewModel, t: Localize, f: Formatter): TemplateResult {
    const rows = this.config?.session_rows ?? DEFAULT_CONFIG.session_rows;
    const list = this.showAll ? v.sessions : v.sessions.slice(0, rows);
    return html`<section>
      <h3>${t("sessions.title")}</h3>
      ${v.sessions.length === 0
        ? html`<div class="status">${t("sessions.none")}</div>`
        : html`<div class="sessions">
            ${list.map((s) => this.renderSession(s, v, t, f))}
            ${v.sessions.length > rows
              ? html`<button class="more" @click=${() => (this.showAll = !this.showAll)}>
                  ${this.showAll ? t("sessions.show_less") : `${t("sessions.show_more")} (${v.sessions.length - rows})`}
                </button>`
              : nothing}
          </div>`}
    </section>`;
  }

  private renderSession(s: Session, v: ViewModel, t: Localize, f: Formatter): TemplateResult {
    const open = this.expanded === s.id;
    return html`
      <button class="srow" aria-expanded=${open} @click=${() => (this.expanded = open ? undefined : s.id)}>
        <span class="badge" style="background:${TYPE_COLOR[s.type]}"><ha-icon icon=${TYPE_ICON[s.type]}></ha-icon></span>
        <span class="when">
          <span>${f.dateTime(s.start)}</span>
          <span class="type">${s.inProgress ? t("sessions.in_progress") : t(`type.${s.type}`)}${s.map ? ` · ${s.map}` : ""}</span>
        </span>
        <span class="num">${f.duration(s.durationMin)}</span>
        <span class="num">${s.areaM2 != null ? f.area(s.areaM2) : ""}</span>
        <span class="num">${s.energyWh ? f.energy(s.energyWh.total) : ""}</span>
      </button>
      ${open ? this.renderDetails(s, v, t, f) : nothing}
    `;
  }

  private renderDetails(s: Session, v: ViewModel, t: Localize, f: Formatter): TemplateResult {
    const row = (label: string, value: string | null | undefined) =>
      value ? html`<dt>${label}</dt><dd>${value}</dd>` : nothing;
    const phases = s.phases
      .map((p) => `${t(`phase.${p.type}`)} ${f.duration((p.end - p.start) / 60)}${p.areaM2 != null ? ` · ${f.area(p.areaM2)}` : ""}`)
      .join(" → ");
    const battery =
      s.batteryStart != null && s.batteryEnd != null
        ? `${f.num(s.batteryStart)} % → ${f.num(s.batteryEnd)} %${s.batteryUsedPct != null && s.batteryUsedPct !== s.batteryStart - s.batteryEnd ? ` (${f.num(s.batteryUsedPct)} %)` : ""}`
        : null;
    const split = s.energyWh
      ? (Object.entries(s.energyWh) as [Activity | "total", number][])
          .filter(([k, wh]) => k !== "total" && wh >= 0.5)
          .sort((a, b) => b[1] - a[1])
          .map(([k, wh]) => ({
            label: t(`activity.${k}`),
            value: wh,
            color: activityFill(k as Activity),
            text: f.energy(wh),
          }))
      : [];
    return html`<dl class="details">
      ${row(t("sessions.phases"), phases || null)}
      ${row(t("sessions.battery"), battery)}
      ${row(
        t("sessions.charging"),
        s.chargeMinutes != null
          ? `${f.duration(s.chargeMinutes)}${s.chargeInterrupted ? ` (${t("sessions.charge_interrupted")})` : ""}`
          : s.chargeInterrupted
            ? t("sessions.charge_interrupted")
            : null,
      )}
      ${row(t("sessions.drying"), s.dryingMinutes ? f.duration(s.dryingMinutes) : null)}
      ${row(t("sessions.drying_estimate"), this.dryingEstimate(s, v, f))}
      ${row(t("sessions.mop_washes"), s.mopWashes ? f.num(s.mopWashes) : null)}
      ${row(t("sessions.bin_emptyings"), s.binEmptyings ? f.num(s.binEmptyings) : null)}
      ${row(t("sessions.interruptions"), s.interruptions ? f.num(s.interruptions) : null)}
      ${row(t("sessions.errors"), s.errors.length ? s.errors.join(", ") : null)}
      ${row(t("sessions.robot_time"), s.robotCleaningTimeMin != null ? f.duration(s.robotCleaningTimeMin) : null)}
      ${split.length ? html`<div class="split">${hBars(split)}</div>` : nothing}
      ${this.timelineOn
        ? html`<button class="more link" @click=${() => this.showDay(this.dayOf(s.start), true)}>
            ${t("timeline.show")}
          </button>`
        : nothing}
    </dl>`;
  }

  // ---------------------------------------------------------------- timeline

  private get timelineOn(): boolean {
    return (this.config?.sections ?? DEFAULT_CONFIG.sections).includes("timeline");
  }

  private dayOf(unix: number): string {
    return localDate(unix, this.timeZone);
  }

  private static shiftDate(date: string, days: number): string {
    const [y, m, d] = date.split("-").map(Number) as [number, number, number];
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
  }

  /** The day on the timeline: the chosen one, else the day of the latest cleaning, else today. */
  private shownDay(v: ViewModel): string {
    if (this.timelineDay) return this.timelineDay;
    // An earlier period: its latest cleaning, else its last day.
    if (this.offset && this.source === "integration" && this.period !== "all") {
      return v.sessions[0] ? this.dayOf(v.sessions[0].start) : v.range.last;
    }
    const latest = this.result?.sessions.reduce<Session | undefined>((a, s) => (!a || s.start > a.start ? s : a), undefined);
    return latest ? this.dayOf(latest.start) : this.dayOf(this.now);
  }

  private showDay(date: string, scroll = false): void {
    this.timelineDay = date;
    this.tlHover = null;
    if (!scroll) return;
    void this.updateComplete.then(() => {
      this.renderRoot.querySelector(".timeline")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }

  private timelineFor(date: string, start: number, end: number): TimelineData | null | "loading" {
    if (this.source === "history") {
      const tl = this.result?.timeline;
      return tl ? sliceTimeline(tl, start, end) : null;
    }
    const cached = this.tlCache.get(date);
    if (cached !== undefined) return cached;
    this.tlCache.set(date, "loading");
    void this.fetchTimeline(date);
    return "loading";
  }

  private async fetchTimeline(date: string): Promise<void> {
    let data: TimelineData | null = null;
    try {
      data = await this.hass!.callWS<TimelineData | null>({
        type: "vacuum_stats/timeline",
        vacuum: this.config!.entity,
        date,
      });
    } catch {
      data = null;
    }
    this.tlCache.set(date, data);
    this.requestUpdate();
  }

  private renderTimeline(v: ViewModel, t: Localize, f: Formatter): TemplateResult {
    const tz = this.timeZone;
    const today = this.dayOf(this.now);
    const first = this.result?.days[0]?.date ?? today;
    const date = this.shownDay(v);
    const start = localMidnight(date, tz);
    const end = localMidnight(VacuumStatsCard.shiftDate(date, 1), tz);
    const data = this.timelineFor(date, start, end);
    const sessions = (this.result?.sessions ?? []).filter((s) => s.start < end && s.dockEnd > start);
    const dayLabel = new Intl.DateTimeFormat(this.uiLanguage, {
      timeZone: tz,
      weekday: "short",
      day: "numeric",
      month: "numeric",
    }).format(new Date((start + 43200) * 1000));
    const timeFmt = new Intl.DateTimeFormat(this.uiLanguage, { timeZone: tz, hour: "2-digit", minute: "2-digit" });
    const hourFmt = new Intl.DateTimeFormat(this.uiLanguage, { timeZone: "UTC", hour: "numeric" });
    const go = (days: number) => this.showDay(VacuumStatsCard.shiftDate(date, days));

    let body: TemplateResult;
    let readout = "";
    let legend: TemplateResult | typeof nothing = nothing;
    if (data === "loading") body = html`<div class="status">${t("timeline.loading")}</div>`;
    else if (!data) body = html`<div class="status">${t("timeline.no_data")}</div>`;
    else {
      if (this.tlHover != null) {
        const a = start + this.tlHover * data.step;
        const w = data.power?.[this.tlHover];
        const act = activityAt(data, a + data.step / 2);
        readout = [
          `${timeFmt.format(new Date(a * 1000))}–${timeFmt.format(new Date((a + data.step) * 1000))}`,
          w != null ? `${f.num(w, w < 10 ? 1 : 0)} ${t("unit.w")}` : null,
          act ? (act === "cleaning" || act === "other" ? `${t(`activity.${act}`)} (${t("timeline.away")})` : t(`activity.${act}`)) : null,
        ]
          .filter(Boolean)
          .join(" · ");
      }
      body = timelineChart({
        start,
        end,
        data,
        sessions,
        hover: this.tlHover,
        readout,
        hint: t("timeline.hint"),
        onHover: (i) => {
          if (i !== this.tlHover) this.tlHover = i;
        },
        activityLabel: (a) => t(`activity.${a}`),
        sessionLabel: (s) =>
          [
            { text: t(`type.${s.type}`) },
            s.map ? { text: s.map, optional: true } : null,
            s.areaM2 != null ? { text: f.area(s.areaM2), optional: true } : null,
            s.energyWh ? { text: f.energy(s.energyWh.total) } : null,
          ].filter((x): x is { text: string; optional?: boolean } => x != null),
        dark: this.dark,
        formatPower: (w) => (w >= 1000 ? `${f.num(w / 1000, 1)} ${t("unit.kw")}` : `${f.num(w)} ${t("unit.w")}`),
        hourLabel: (h) => (h > 0 && h < 24 ? hourFmt.format(new Date(Date.UTC(2000, 0, 1, h))) : ""),
      });
      // "Other" (on the way, paused) and "unknown" look the same; one legend entry for both.
      const used = ACTIVITIES.filter((a) => a !== "standby" && a !== "unknown" && data.bands.some(([, , k]) => k === a));
      if (!used.includes("other") && data.bands.some(([, , k]) => k === "unknown")) used.push("unknown");
      legend = html`<div class="legend">
        ${data.power ? html`<span><i class="line"></i>${t("timeline.power")}</span>` : nothing}
        ${used.map((a) => html`<span><i style="background:${activityFill(a)};opacity:.55"></i>${t(`activity.${a}`)}</span>`)}
        ${data.peaks.length ? html`<span><i class="tri"></i>${t("timeline.peak")}</span>` : nothing}
      </div>`;
    }

    return html`<section class="timeline">
      <h3>
        ${t("timeline.title")}
        <span class="chips" role="group">
          <button aria-label=${t("timeline.prev")} title=${t("timeline.prev")} ?disabled=${date <= first} @click=${() => go(-1)}>‹</button>
          <button aria-pressed=${date === today} @click=${() => this.showDay(today)}>
            ${date === today ? t("timeline.today") : dayLabel}
          </button>
          <button aria-label=${t("timeline.next")} title=${t("timeline.next")} ?disabled=${date >= today} @click=${() => go(1)}>›</button>
        </span>
      </h3>
      ${body}
      ${legend}
    </section>`;
  }

  private renderEnergy(v: ViewModel, t: Localize, f: Formatter): TemplateResult {
    const total = v.energySplit!.reduce((a, x) => a + x.wh, 0);
    return html`<section>
      <h3>${t("energy.title")}</h3>
      ${hBars(
        v.energySplit!.map((x) => ({
          label: t(`activity.${x.activity}`),
          value: x.wh,
          color: activityFill(x.activity),
          text: `${f.energy(x.wh)} · ${x.wh / total < 0.005 ? "<1" : f.num((x.wh / total) * 100)} %`,
        })),
      )}
    </section>`;
  }

  private renderMetrics(v: ViewModel, t: Localize, f: Formatter): TemplateResult | typeof nothing {
    const types = Object.entries(v.byType);
    if (!types.length && v.chargeWhPerPct == null) return nothing;
    const dash = "–";
    return html`<section>
      <h3>${t("metrics.title")}</h3>
      ${types.length
        ? html`<div class="table-wrap"><table>
            <thead>
              <tr>
                <th>${t("metrics.type")}</th>
                <th>${t("metrics.count")}</th>
                <th>${t("metrics.speed")}</th>
                ${v.hasEnergy ? html`<th>${t("metrics.wh_per_m2")}</th><th>${t("metrics.wh_per_session")}</th>` : nothing}
                <th>${t("metrics.battery_per_m2")}</th>
              </tr>
            </thead>
            <tbody>
              ${types.map(
                ([type, g]) => html`<tr>
                  <td><span class="type-cell"><ha-icon icon=${TYPE_ICON[type as keyof typeof TYPE_ICON]}></ha-icon>${t(`type.${type}`)}</span></td>
                  <td>${f.num(g.sessions)}</td>
                  <td>${g.speedM2PerH != null ? f.num(g.speedM2PerH, 0) : dash}</td>
                  ${v.hasEnergy
                    ? html`<td>${g.whPerM2 != null ? f.num(g.whPerM2, 1) : dash}</td>
                        <td>${g.whPerSession != null ? f.num(g.whPerSession, 0) : dash}</td>`
                    : nothing}
                  <td>${g.batteryPctPerM2 != null ? f.num(g.batteryPctPerM2, 2) : dash}</td>
                </tr>`,
              )}
            </tbody>
          </table></div>`
        : nothing}
      ${v.chargeWhPerPct != null || v.chargeMinPerPct != null
        ? html`<div class="learned">
            ${v.chargeWhPerPct != null
              ? html`<span>${t("metrics.charge_wh_per_pct")}</span><b>${f.num(v.chargeWhPerPct, 2)} Wh</b>`
              : nothing}
            ${v.chargeMinPerPct != null
              ? html`<span>${t("metrics.charge_min_per_pct")}</span><b>${f.num(v.chargeMinPerPct, 1)} min</b>`
              : nothing}
          </div>`
        : nothing}
    </section>`;
  }

  /** Drying share of a mopping session: dock energy minus the learned charging energy. */
  private dryingEstimate(s: Session, v: ViewModel, f: Formatter): string | null {
    if (!s.energyWh || !s.dryingMinutes || v.chargeWhPerPct == null || s.batteryUsedPct == null) return null;
    const dock = s.energyWh.charging + s.energyWh.charging_drying + s.energyWh.drying;
    const drying = Math.max(0, dock - s.batteryUsedPct * v.chargeWhPerPct);
    return f.energy(drying);
  }

  private renderBattery(v: ViewModel, t: Localize, f: Formatter): TemplateResult | typeof nothing {
    const done = [...v.sessions].filter((s) => !s.inProgress).sort((a, b) => a.start - b.start);
    // Both figures differ by cleaning type (charging is slower while the dock dries the mop),
    // so the trend uses the most common type only.
    const counts = new Map<string, number>();
    for (const s of done) counts.set(s.type, (counts.get(s.type) ?? 0) + 1);
    const mainType = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const charge = done
      .filter(
        (s) => s.type === mainType && (s.batteryUsedPct ?? 0) >= 10 && s.chargeMinutes != null && !s.chargeInterrupted,
      )
      .map((s) => ({ x: s.start, y: s.chargeMinutes! / s.batteryUsedPct! }));
    const use = done
      .filter((s) => s.type === mainType && (s.batteryUsedPct ?? 0) >= 10 && (s.areaM2 ?? 0) > 5)
      .map((s) => ({ x: s.start, y: s.batteryUsedPct! / s.areaM2! }));
    if (charge.length < 2 && use.length < 2) return nothing;
    const trend = (pts: { x: number; y: number }[]) => {
      if (pts.length < 6) return t("battery.too_few");
      // A few weeks only show normal variation; a trend needs months.
      if (pts[pts.length - 1]!.x - pts[0]!.x < TREND_MIN_DAYS * 86400) return t("battery.need_time");
      const n = Math.floor(pts.length / 3);
      const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;
      const first = med(pts.slice(0, n).map((p) => p.y));
      const last = med(pts.slice(-n).map((p) => p.y));
      const pct = ((last - first) / first) * 100;
      return t("battery.trend", { pct: `${pct >= 0 ? "+" : "−"}${f.num(Math.abs(pct))} %` });
    };
    // Until there is enough data for a trend, the points are shown without a line through them.
    const hasTrend = (pts: { x: number; y: number }[]) =>
      pts.length >= 6 && pts[pts.length - 1]!.x - pts[0]!.x >= TREND_MIN_DAYS * 86400;
    const block = (title: string, pts: { x: number; y: number }[], unit: string, digits: number) =>
      pts.length < 2
        ? nothing
        : html`<div class="trend">
            <div class="trend-head">
              <span>${title}</span>
              <b>${f.num(pts[pts.length - 1]!.y, digits)} ${unit}</b>
            </div>
            ${trendChart(pts, (y) => `${f.num(y, digits)} ${unit}`, (x) => f.date(x), hasTrend(pts))}
            <div class="trend-foot">${trend(pts)}</div>
          </div>`;
    return html`<section>
      <h3>${t("battery.title")}</h3>
      <div class="trends">
        ${block(t("battery.charge_time"), charge, "min/%", 2)}
        ${block(t("battery.use_per_area"), use, "%/m²", 2)}
      </div>
      <div class="note" style="margin-top:6px">
        ${mainType ? `${t("battery.type_note", { type: t(`type.${mainType}`) })} ` : ""}${t("battery.hint")}
      </div>
    </section>`;
  }

  private renderNote(t: Localize, f: Formatter): TemplateResult | typeof nothing {
    if (this.firstTime == null) return nothing;
    if (this.source === "integration") {
      return html`<div class="note">${t("status.integration_from", { date: f.date(this.firstTime) })}</div>`;
    }
    const periodStart = this.now - periodDays(this.period) * 86400;
    const partial = this.firstTime > periodStart + 3600;
    const guide = `https://github.com/fraatti/vacuum-stats/blob/main/docs/${this.uiLanguage === "fi" ? "SETUP.fi.md" : "SETUP.md"}`;
    return html`<div class="note">
      ${partial ? html`${t("status.history_from", { date: f.date(this.firstTime) })} ` : nothing}
      ${this.integrationNotSetUp
        ? html`${t("status.integration_not_set_up")}
            <a href="#" @click=${this.openIntegrationSetup}>${t("status.set_up_integration")}</a>`
        : html`${t("status.integration_hint")}
            <a href=${guide} target="_blank" rel="noreferrer">${t("status.setup_guide")}</a>`}
    </div>`;
  }

  /** Opens Home Assistant's "add integration" dialog for Vacuum Stats. */
  private openIntegrationSetup = (e: Event): void => {
    e.preventDefault();
    window.history.pushState(null, "", "/config/integrations/dashboard/add?domain=vacuum_stats");
    window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
  };
}

window.customCards = window.customCards ?? [];
window.customCards.push({
  type: "vacuum-stats-card",
  name: "Vacuum Stats Card",
  description: "Robot vacuum usage and energy statistics",
  preview: true,
  documentationURL: "https://github.com/fraatti/vacuum-stats-card",
});
