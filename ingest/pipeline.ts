// Orchestrates adapters -> normalization worker, one transaction per permit so one bad row
// never poisons a batch. Shared by the cron worker (ingest/run.ts) and the seeder.
import { pool } from "../lib/db";
import { ADAPTERS } from "./adapters";
import { mergePermit, stakeholderKey } from "./normalize/merge";
import type { RawParty, RawPermit } from "./types";

/** Fixture rows may carry `__contacts` (demo contact details); fold them into parties by name. */
function attachContacts(p: RawPermit): RawPermit {
  const extra = ((p.raw as any)?.__contacts ?? []) as RawParty[];
  if (!extra.length) return p;
  const parties = [...(p.parties ?? [])];
  for (const c of extra) {
    const i = parties.findIndex((x) => stakeholderKey(x.name) === stakeholderKey(c.name));
    if (i >= 0) parties[i] = { ...parties[i], ...c };
    else parties.push(c);
  }
  return { ...p, parties };
}

export interface RunOptions { cities: string[]; mode: "live" | "mock"; sinceDays: number; limit: number; allowLLM: boolean }

export async function runIngest(opts: RunOptions) {
  const summary: Record<string, { fetched: number; newProjects: number; merged: number; skipped: number; errors: number }> = {};
  for (const id of opts.cities) {
    const adapter = ADAPTERS[id];
    if (!adapter) { console.warn(`[ingest] unknown city adapter "${id}"`); continue; }
    const s = (summary[id] = { fetched: 0, newProjects: 0, merged: 0, skipped: 0, errors: 0 });
    const run = await pool.query("INSERT INTO ingest_runs(source, mode) VALUES ($1,$2) RETURNING id", [id, opts.mode]);
    let errorSample: string | null = null;
    let permits: RawPermit[] = [];
    try {
      permits = (await adapter.fetch({ mode: opts.mode, sinceDays: opts.sinceDays, limit: opts.limit })).map(attachContacts);
    } catch (e) {
      s.errors++; errorSample = `fetch: ${(e as Error).message}`;
      console.error(`[ingest] ${id} fetch failed: ${(e as Error).message}`);
    }
    s.fetched = permits.length;
    // Building permits first so trade permits attach to a project whose scale is already set.
    permits.sort((a, b) => Number(!!a.category && a.category !== "demolition") - Number(!!b.category && b.category !== "demolition")
      || (a.issued_date ?? a.applied_date ?? "").localeCompare(b.issued_date ?? b.applied_date ?? ""));
    for (const p of permits) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const r = await mergePermit(client, p, { offline: opts.mode === "mock", allowLLM: opts.allowLLM });
        await client.query("COMMIT");
        if (r.skipped) s.skipped++; else if (r.createdProject) s.newProjects++; else s.merged++;
      } catch (e) {
        await client.query("ROLLBACK");
        s.errors++; errorSample = errorSample ?? `${p.permit_number}: ${(e as Error).message}`;
        console.error(`[ingest] ${id} ${p.permit_number}: ${(e as Error).message}`);
      } finally {
        client.release();
      }
    }
    await pool.query(
      "UPDATE ingest_runs SET finished_at=now(), fetched=$2, new_projects=$3, merged=$4, errors=$5, error_sample=$6 WHERE id=$1",
      [run.rows[0].id, s.fetched, s.newProjects, s.merged, s.errors, errorSample],
    );
    console.log(`[ingest] ${id}: fetched ${s.fetched}, new projects ${s.newProjects}, merged ${s.merged}, unchanged ${s.skipped}, errors ${s.errors}`);
  }
  return summary;
}
