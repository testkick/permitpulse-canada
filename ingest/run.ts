// Cron entrypoint. On Railway: a second service from this repo with start command `npm run ingest`
// and a cron schedule (e.g. "0 10 * * *" = 3am Pacific). It exits when done, as Railway cron requires.
import { pool } from "../lib/db";
import { runIngest } from "./pipeline";
import { removeDemoData } from "./remove-demo";
import { segmentProjects } from "./segment";
import { enrichFromCalgaryDPs } from "./enrich/calgary-dp";
import { enrichFromWeb } from "./enrich/web";

async function main() {
  const mode = (process.env.INGEST_MODE ?? "live") as "live" | "mock";
  if (mode === "live" && process.env.REMOVE_DEMO_DATA === "true") await removeDemoData();
  const cities = (process.env.INGEST_CITIES ?? "vancouver,toronto,calgary,edmonton,montreal").split(",").map((s) => s.trim()).filter(Boolean);
  const summary = await runIngest({
    cities, mode,
    sinceDays: Number(process.env.INGEST_LOOKBACK_DAYS ?? 14),
    limit: Number(process.env.INGEST_LIMIT_PER_CITY ?? 500),
    allowLLM: mode === "live" || process.env.LLM_IN_MOCK === "true",
  });
  // Tag new projects and age the build phase of existing ones (phase depends on elapsed time)
  const seg = await segmentProjects();
  console.log(`[segment] scanned ${seg.scanned}, updated ${seg.changed}`);
  // Who's behind projects the permits don't name: city development applications, then web search
  if (mode === "live" && cities.includes("calgary") && process.env.ENRICH_CALGARY_DP !== "false") await enrichFromCalgaryDPs();
  if (mode === "live" && process.env.ENRICH_WEB !== "false") await enrichFromWeb();
  const errors = Object.values(summary).reduce((n, s) => n + s.errors, 0);
  await pool.end();
  process.exit(errors && Object.values(summary).every((s) => s.fetched === 0) ? 1 : 0);
}

main().catch(async (e) => { console.error(e); await pool.end().catch(() => {}); process.exit(1); });
