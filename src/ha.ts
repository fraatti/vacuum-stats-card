/** The parts of Home Assistant's frontend `hass` object this card uses. */
export interface HassEntityState {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown> & {
    friendly_name?: string;
    unit_of_measurement?: string;
    device_class?: string;
  };
  last_changed: string;
  last_updated: string;
}

export interface HassEntityRegistryEntry {
  entity_id: string;
  device_id?: string | null;
  platform?: string;
  translation_key?: string | null;
  hidden?: boolean;
}

export interface HassDevice {
  id: string;
  name?: string | null;
  name_by_user?: string | null;
  via_device_id?: string | null;
  manufacturer?: string | null;
  model?: string | null;
}

export interface HomeAssistant {
  states: Record<string, HassEntityState>;
  entities?: Record<string, HassEntityRegistryEntry>;
  devices?: Record<string, HassDevice>;
  language?: string;
  locale?: { language: string; number_format?: string; time_format?: string };
  config: { time_zone: string };
  /** Translated state of an entity (Home Assistant 2024.4+). */
  formatEntityState?(stateObj: HassEntityState, state?: string): string;
  callWS<T>(msg: Record<string, unknown>): Promise<T>;
}

export interface LovelaceCardEditor extends HTMLElement {
  hass?: HomeAssistant;
  setConfig(config: unknown): void;
}

declare global {
  interface Window {
    customCards?: { type: string; name: string; description?: string; preview?: boolean; documentationURL?: string }[];
  }
  interface HTMLElementTagNameMap {
    "vacuum-stats-card": HTMLElement;
  }
}

/** Fire a DOM event the way Home Assistant expects (bubbles out of shadow roots). */
export function fireEvent(node: HTMLElement, type: string, detail: unknown): void {
  node.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
}
