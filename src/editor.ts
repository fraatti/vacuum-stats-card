import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { ALL_SECTIONS, DEFAULT_CONFIG, PERIODS, type VacuumStatsCardConfig } from "./config";
import { DEVICE_ROLES, discoverRoles } from "./data/discovery";
import { fireEvent, type HomeAssistant } from "./ha";
import { languageOf, localizer } from "./localize/localize";

/** Visual editor shown in Home Assistant's card configuration dialog. */
@customElement("vacuum-stats-card-editor")
export class VacuumStatsCardEditor extends LitElement {
  @property({ attribute: false }) hass?: HomeAssistant;
  @state() private config?: VacuumStatsCardConfig;

  static override styles = css`
    .detected {
      margin-top: 16px;
      font-size: 0.85rem;
    }
    .detected h4 {
      margin: 0 0 6px;
      font-weight: 500;
    }
    .detected dl {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 2px 12px;
      margin: 0;
    }
    .detected dt {
      color: var(--secondary-text-color);
    }
    .detected dd {
      margin: 0;
      font-family: var(--code-font-family, monospace);
      overflow-wrap: anywhere;
    }
    .missing {
      color: var(--secondary-text-color);
      font-style: italic;
      font-family: inherit;
    }
  `;

  setConfig(config: VacuumStatsCardConfig): void {
    this.config = config;
  }

  private get t() {
    return localizer(languageOf(this.hass?.locale?.language ?? this.hass?.language));
  }

  private schema() {
    const t = this.t;
    return [
      { name: "entity", required: true, selector: { entity: { domain: "vacuum" } } },
      { name: "title", selector: { text: {} } },
      {
        type: "grid",
        name: "",
        schema: [
          {
            name: "period",
            selector: {
              select: { mode: "dropdown", options: PERIODS.map((p) => ({ value: p, label: t(`period.${p}`) })) },
            },
          },
          { name: "session_rows", selector: { number: { min: 1, max: 30, mode: "box" } } },
          { name: "max_width", selector: { number: { min: 300, max: 3000, step: 10, mode: "box", unit_of_measurement: "px" } } },
        ],
      },
      { name: "energy_entity", selector: { entity: { domain: "sensor", device_class: "energy" } } },
      { name: "power_entity", selector: { entity: { domain: "sensor", device_class: "power" } } },
      {
        name: "sections",
        selector: {
          select: {
            multiple: true,
            mode: "list",
            options: ALL_SECTIONS.map((s) => ({ value: s, label: t(`editor.section.${s}`) })),
          },
        },
      },
    ];
  }

  private label = (s: { name: string }): string => this.t(`editor.${s.name}`);

  private changed(ev: CustomEvent<{ value: Partial<VacuumStatsCardConfig> }>): void {
    ev.stopPropagation();
    const value = { ...this.config, ...ev.detail.value } as VacuumStatsCardConfig;
    for (const k of Object.keys(value) as (keyof VacuumStatsCardConfig)[]) {
      const v = value[k];
      if (v === "" || v === undefined || (Array.isArray(v) && v.length === 0)) delete value[k];
    }
    this.config = value;
    fireEvent(this, "config-changed", { config: value });
  }

  protected override render(): TemplateResult | typeof nothing {
    if (!this.hass || !this.config) return nothing;
    const data = {
      period: DEFAULT_CONFIG.period,
      session_rows: DEFAULT_CONFIG.session_rows,
      sections: DEFAULT_CONFIG.sections,
      ...this.config,
    };
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${data}
        .schema=${this.schema()}
        .computeLabel=${this.label}
        @value-changed=${this.changed}
      ></ha-form>
      ${this.renderDetected()}
    `;
  }

  private renderDetected(): TemplateResult | typeof nothing {
    const entity = this.config?.entity;
    if (!this.hass || !entity || !this.hass.states[entity]) return nothing;
    const t = this.t;
    const found = discoverRoles(this.hass, entity);
    const overrides = this.config?.entities ?? {};
    return html`<div class="detected">
      <h4>${t("editor.detected")}</h4>
      <dl>
        ${DEVICE_ROLES.map((role) => {
          const id = role in overrides ? overrides[role] : found[role];
          return html`<dt>${t(`editor.role.${role}`)}</dt>
            <dd>${id ? id : html`<span class="missing">${t("editor.not_detected")}</span>`}</dd>`;
        })}
      </dl>
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "vacuum-stats-card-editor": VacuumStatsCardEditor;
  }
}
