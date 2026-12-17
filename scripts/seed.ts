// Demo seed: runs the 30 fixture permits (Toronto, Vancouver, Calgary, Montreal) through the
// real normalization pipeline in offline mode, so the seed also exercises dedupe + merge.
// Runs on every boot but only writes when the projects table is empty (unless --force).
import { pool } from "../lib/db";
import { runIngest } from "../ingest/pipeline";
import { segmentProjects } from "../ingest/segment";

async function main() {
  const force = process.argv.includes("--force");
  if (!force && process.env.SEED_ON_EMPTY === "false") { console.log("[seed] disabled"); return pool.end(); }
  const { rows } = await pool.query("SELECT count(*)::int AS n FROM projects");
  if (!force && rows[0].n > 0) { console.log(`[seed] skipped, ${rows[0].n} projects present`); return pool.end(); }
  await runIngest({ cities: ["toronto", "vancouver", "calgary", "montreal"], mode: "mock", sinceDays: 3650, limit: 1000, allowLLM: false });
  await segmentProjects();
  const counts = await pool.query(`SELECT (SELECT count(*) FROM projects) p, (SELECT count(*) FROM permits) pe,
    (SELECT count(*) FROM stakeholders) s`);
  console.log("[seed] done", counts.rows[0]);
  await pool.end();
}

main().catch(async (e) => { console.error(e); await pool.end().catch(() => {}); process.exit(1); });
