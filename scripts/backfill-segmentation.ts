// One-time (and safe to re-run) backfill of work_scope / build_phase / target_trades for existing
// projects. Reads permit descriptions, statuses and child trade permits; writes only changed rows,
// in batches, so it can run against the live database while the site is up.
//   npm run backfill:segmentation            (all projects)
//   BATCH_SIZE=200 npm run backfill:segmentation
import { pool } from "../lib/db";
import { segmentProjects } from "../ingest/segment";

async function main() {
  const t = Date.now();
  const r = await segmentProjects({ batchSize: Number(process.env.BATCH_SIZE ?? 500), log: true });
  const dist = await pool.query(`SELECT work_scope, build_phase, count(*)::int n FROM projects GROUP BY 1,2 ORDER BY 1,2`);
  console.log(`[backfill] done in ${((Date.now() - t) / 1000).toFixed(1)}s: scanned ${r.scanned}, updated ${r.changed}`);
  console.table(dist.rows);
  await pool.end();
}

main().catch(async (e) => { console.error(e); await pool.end().catch(() => {}); process.exit(1); });
