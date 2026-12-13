import { build, context } from "esbuild";

const watch = process.argv.includes("--watch");
const options = {
  entryPoints: ["src/vacuum-stats-card.ts"],
  bundle: true,
  format: "esm",
  target: "es2021",
  minify: !watch,
  sourcemap: false,
  outfile: "dist/vacuum-stats-card.js",
  legalComments: "none",
  logLevel: "info",
};
// The demo page also uses the computation on its own (mock integration timelines).
const demo = { ...options, entryPoints: ["src/stats/index.ts"], outfile: "dist/stats.js", logLevel: "warning" };
if (watch) await (await context(options)).watch();
else await Promise.all([build(options), build(demo)]);
