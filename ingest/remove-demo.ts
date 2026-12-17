// Removes the demo seed (ingest/fixtures) from a database that now holds live data.
// Matches seed permits by (source, permit number) AND created before the first live ingest run,
// so a real permit can never be caught. Any project a demo permit touched is deleted whole
// (its value/units/scale may have come from the demo row); the ingest run that follows
// re-fetches the lookback window and rebuilds those projects from real permits only.
// Idempotent: a no-op once the demo rows are gone.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pool } from "../lib/db";

const ID_FIELD: Record<string, (r: any) => string> = {
  toronto: (r) => String(r.PERMIT_NUM).trim(),
  vancouver: (r) => String(r.permitnumber),
  calgary: (r) => String(r.permitnum),
  montreal: (r) => String(r.id_permis ?? r.no_demande),
  edmonton: (r) => String(r.permit_number ?? r.row_id),
};

export async function removeDemoData() {
  const pairs: [string, string][] = [];
  for (const [source, id] of Object.entries(ID_FIELD)) {
    const rows = JSON.parse(readFileSync(join(process.cwd(), "ingest", "fixtures", `${source}.json`), "utf8")) as any[];
    for (const r of rows) pairs.push([source, id(r)]);
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const demo = await client.query(
      `SELECT DISTINCT p.project_id FROM permits p
       JOIN unnest($1::text[], $2::text[]) AS d(source, num) ON d.source = p.source AND d.num = p.municipal_permit_number
       WHERE p.created_at < COALESCE((SELECT min(started_at) FROM ingest_runs WHERE mode = 'live'), now())`,
      [pairs.map((x) => x[0]), pairs.map((x) => x[1])],
    );
    const ids = demo.rows.map((r) => r.project_id);
    if (!ids.length) { await client.query("ROLLBACK"); console.log("[remove-demo] no demo data present"); return; }
    const real = await client.query(
      `SELECT count(*)::int n FROM permits WHERE project_id = ANY($1) AND NOT ((source, municipal_permit_number) IN
         (SELECT * FROM unnest($2::text[], $3::text[])))`,
      [ids, pairs.map((x) => x[0]), pairs.map((x) => x[1])],
    );
    const del = await client.query("DELETE FROM projects WHERE id = ANY($1)", [ids]);
    const st = await client.query("DELETE FROM stakeholders s WHERE NOT EXISTS (SELECT 1 FROM project_stakeholders ps WHERE ps.stakeholder_id = s.id)");
    await client.query("DELETE FROM ingest_runs WHERE mode = 'mock'");
    await client.query("COMMIT");
    console.log(`[remove-demo] deleted ${del.rowCount} projects (${real.rows[0].n} real permits on them will be re-fetched), ${st.rowCount} orphaned stakeholders`);
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}
