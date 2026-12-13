# Vacuum Stats Card

A Home Assistant dashboard card that shows how your robot vacuum is used and how much electricity it uses: cleanings, cleaning time, cleaned area, vacuuming vs. mopping, and – if the dock's outlet is measured – the energy of every cleaning, split into charging, mop washing, mop drying and standby.

Built for **Roborock** (core integration) first. Other vacuums work with less detail.

<img src="docs/card-desktop.png" alt="The card on a computer: the robot's current status and ‹ › period navigation in the header, key figures on top, then two columns – energy over time and the cleaning list on the left, energy by activity, efficiency and battery health on the right">

On a phone or in a narrow column the sections stack:

<p>
  <img src="docs/screenshot-light.png" width="380" alt="The card in a light theme, in Finnish: key figures, energy per day, cleanings with details, energy by activity and efficiency per cleaning type">
  <img src="docs/screenshot-dark.png" width="380" alt="The card in a dark theme over the last 7 days">
</p>

> **Status: pre-release (0.1.0-beta).** Tested with a Roborock Saros 20 and a Shelly Plug S Gen3 on the dock.

## What it shows

| Section | Content |
|---|---|
| Header | What the robot is doing now (from Home Assistant's live state: cleaning, returning, charging, drying with the time left…), its map, battery and the dock's power, plus any error. With the integration, ‹ › next to the period buttons steps back to earlier weeks, 30-day periods or years |
| Key figures | Cleanings, cleaning time, area, energy, energy per cleaning, standby power |
| Over time | Bars per day (7 / 30 days) or month (12 months): energy split by activity, cleanings by type, time or area. Tap a day to open it on the timeline |
| Cleanings | Every cleaning with type, map, duration, area and energy. Tap one for phases (vacuuming → mopping), battery used, charging time, mop washes and drying, interruptions, errors and its energy by activity; *Show on the timeline* opens its day |
| Energy by activity | Standby, charging, charging + drying, mop drying, mop washing, bin emptying |
| Efficiency | Per cleaning type: m²/h, Wh/m², Wh per cleaning and battery % per m², plus the learned charging energy and time per battery percent |
| Power and activity | One day at a time: the dock's power over background colours for what the robot was doing, the day's cleanings above it, short peaks (bin emptying, mop washing) marked. ‹ › moves between days |
| Battery health | Charging time per battery % and battery used per m² for every cleaning over time; the trend appears once two months of cleanings are recorded |

Languages: **English** and **Finnish** – the card follows your Home Assistant language.

### Features in pictures

<table>
  <tr>
    <td width="50%"><img src="docs/card-session-details.png" alt="A cleaning opened: phases, battery, charging, mop washes, drying and the energy split of that cleaning"><br><b>Every cleaning in detail.</b> Tap a cleaning for its phases, battery use, charging and drying times, mop washes, interruptions and where its energy went.</td>
    <td width="50%"><img src="docs/card-energy-efficiency-battery.png" alt="Energy by activity, the efficiency table per cleaning type and two battery health charts"><br><b>Where the electricity goes.</b> Energy by activity, efficiency per cleaning type and the battery's health over time.</td>
  </tr>
</table>

<img src="docs/card-timeline.png" alt="A day's power line over coloured activity bands, with a vacuuming and a mopping, a 518 W bin-emptying peak and a 1.3 kW mop-washing peak">

### Layout on a wide screen

The card adapts to its own width, not the window's. From about 720 px it fits on one screen: the bars and the cleanings on the left, the timeline and tabs for *Energy by activity*, *Efficiency* and *Battery health* on the right. In a narrow column or on a phone the sections are stacked.

To give it room on a computer without stretching it across the whole screen, put it in a **Panel (single card)** view and set **Maximum width**, for example 1100 px – the card then sits centred at that width:

```yaml
type: custom:vacuum-stats-card
entity: vacuum.saros_20
max_width: 1100
```

## Data sources

The card works in two modes and picks the best one automatically:

1. **With the [Vacuum Stats integration](https://github.com/fraatti/vacuum-stats)** (recommended): the integration records every cleaning permanently, so the card can show months and years. The latest cleaning shows at once, even while the dock is still drying the mop.
2. **Without it**: the card computes everything from Home Assistant's recorder history in your browser, and its footnote links to the setup guide (or to *Set it up* when the integration is installed but not set up for this vacuum). This only reaches as far back as the recorder keeps history (`purge_keep_days`, 10 days by default).

The entities of a Roborock vacuum (status, battery, cleaning area, mop attached, mop drying time, map, errors…) are found automatically from the vacuum's device and its dock.

## Installation

### HACS

1. HACS → ⋮ → **Custom repositories** → add `https://github.com/fraatti/vacuum-stats-card`, type **Dashboard**.
2. Install **Vacuum Stats Card** and reload the browser.

### Manual

1. Download `vacuum-stats-card.js` from the [latest release](https://github.com/fraatti/vacuum-stats-card/releases).
2. Copy it to `<config>/www/vacuum-stats-card.js`.
3. Settings → Dashboards → ⋮ → **Resources** → add `/local/vacuum-stats-card.js` as a JavaScript module.

## Configuration

Add the card from the card picker (**Vacuum Stats Card**) and use the visual editor, or in YAML. A step-by-step guide with pictures is in the integration's [setup guide](https://github.com/fraatti/vacuum-stats/blob/main/docs/SETUP.md) ([suomeksi](https://github.com/fraatti/vacuum-stats/blob/main/docs/SETUP.fi.md)).

<img src="docs/card-editor.png" width="360" alt="The card editor: vacuum, title, default period, cleanings in the list, maximum width, energy and power sensors and the sections to show">

In YAML:

```yaml
type: custom:vacuum-stats-card
entity: vacuum.saros_20
energy_entity: sensor.dock_plug_energy   # optional, kWh counter on the dock's outlet
power_entity: sensor.dock_plug_power     # optional, W – needed for the energy split
```

| Option | Default | Description |
|---|---|---|
| `entity` | – | **Required.** The vacuum entity. |
| `title` | vacuum name | Card title. |
| `period` | `30d` | Period shown first: `7d`, `30d`, `12m` or `all`. |
| `energy_entity` | – | Energy sensor (kWh) measuring the dock's outlet. Without the integration only. |
| `power_entity` | – | Power sensor (W) measuring the dock's outlet. Without the integration only. |
| `sections` | all | Any of `kpis`, `timeseries`, `sessions`, `energy`, `metrics`, `battery`, `timeline`. |
| `session_rows` | `5` | Cleanings listed before "Show more". |
| `max_width` | – | Widest the card grows, in px. Useful in a panel view; the card is centred. |
| `entities` | auto | Override detected entities by role: `status`, `battery`, `area`, `cleaningTime`, `mopAttached`, `cleaningMode`, `drying`, `map`, `error`. An empty value switches a role off. |

With the integration installed, the energy sensors are set in the integration and the card options above are ignored for data.

## How the numbers are made

Sensor units are read from the entities (Wh or kWh, W or kW, m² or ft²). Cleanings are detected from the vacuum's status; vacuuming and mopping phases from the "mop attached" sensor; area as the sum of the robot's area counter between resets (Roborock resets it when the mop part starts). Energy is integrated from the power sensor per activity and scaled to the energy counter, so totals always match the plug. The full rules are in the [specification](https://github.com/fraatti/vacuum-stats/blob/main/docs/SPEC.md).

## Adding a language

Copy `src/localize/en.json` to `src/localize/<code>.json`, translate the values, add it to `LANGUAGES` in `src/localize/localize.ts` and open a pull request.

## Development

```bash
npm ci
npm test          # vitest, includes the reference dataset
npm run build     # dist/vacuum-stats-card.js
npm run golden    # regenerate test/golden/saros20_expected.json (shared with the integration)
python3 -m http.server 8765   # then open http://localhost:8765/demo/
```

The demo page runs the card against a mocked Home Assistant with the reference dataset (`?dark=1`, `?period=7d|30d|12m`, `?integration=1`).

## License

[MIT](LICENSE)
