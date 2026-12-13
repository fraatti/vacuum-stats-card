/**
 * Writes test/golden/saros20_expected.json from the current implementation.
 * Run only after checking a change on purpose: `npm run golden`.
 * The same file is used by the Python integration's tests.
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { computeStats } from "../src/stats";
import { loadFixture, toInput } from "../test/fixture";

const fx = loadFixture();
const result = computeStats(toInput(fx), { timeZone: fx.time_zone });
const out = fileURLToPath(new URL("../test/golden/saros20_expected.json", import.meta.url));
writeFileSync(out, JSON.stringify(result, null, 2) + "\n");
console.log(`wrote ${out}: ${result.sessions.length} sessions, ${result.energyWh?.total} Wh`);

// One day's timeline (30 Jan 2026, Helsinki: a vacuuming and a mopping with drying).
const dayStart = Date.parse("2027-01-30T00:00:00+02:00") / 1000;
const day = computeStats(toInput(fx), {
  timeZone: fx.time_zone,
  timeline: { start: dayStart, end: dayStart + 86400, step: 300 },
});
const tlOut = fileURLToPath(new URL("../test/golden/saros20_timeline_day.json", import.meta.url));
writeFileSync(tlOut, JSON.stringify(day.timeline) + "\n");
console.log(`wrote ${tlOut}: ${day.timeline?.bands.length} bands, ${day.timeline?.peaks.length} peaks`);
