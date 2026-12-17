import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pool } from "../lib/db";

async function main() {
  const reset = process.argv.includes("--reset");
  const client = await pool.connect();
  try {
    if (reset) {
      console.log("[migrate] dropping schema public");
      await client.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    }
    // web and ingest both migrate on start; serialize them so a deploy never applies a file twice
    await client.query("SELECT pg_advisory_lock(727001)");
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    const dir = join(process.cwd(), "db", "migrations");
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    for (const f of files) {
      const done = await client.query("SELECT 1 FROM schema_migrations WHERE name=$1", [f]);
      if (done.rowCount) continue;
      console.log(`[migrate] applying ${f}`);
      await client.query("BEGIN");
      await client.query(readFileSync(join(dir, f), "utf8"));
      await client.query("INSERT INTO schema_migrations(name) VALUES ($1)", [f]);
      await client.query("COMMIT");
    }
    console.log("[migrate] up to date");
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    await client.query("SELECT pg_advisory_unlock(727001)").catch(() => {});
    client.release();
    await pool.end();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
