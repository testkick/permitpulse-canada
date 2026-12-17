// Calgary development permits (data.calgary.ca 6933-unw5) name the applicant: usually the developer,
// owner or their architect/designer. Development permits come months before the building permit,
// so they fill in who is behind projects whose building permit names nobody.
// Calgary marks private applicants as "Non Business"; those, and any individual's name, are skipped.
import { pool } from "../../lib/db";
import { getJSON, isoDaysAgo, socrataHeaders } from "../adapters/_shared";
import { normalizeAddress } from "../normalize/address";
import { roleFromName } from "../normalize/classify";
import { linkStakeholder, looksLikeCompany } from "./link";
import type { StakeholderRole } from "../types";

const URL_ = "https://data.calgary.ca/resource/6933-unw5.json";
const SKIP = /\b(non business|surveys?|surveying|geomatics|permit solutions|permits?\b|expedit\w*|signs?\b|signage|landscap\w*|massage|tronnes)\b/i;
const DEVELOPER = /\b(develop\w*|properties|property|holdings|capital|real estate|land|investments?|realty|communities|living|ventures)\b/i;

export function dpRole(applicant: string): StakeholderRole {
  if (/architect/i.test(applicant)) return "architect";
  if (DEVELOPER.test(applicant)) return "developer";
  return roleFromName(applicant, "building") ?? "developer";
}

export interface DpRow { permitnum: string; address: string; applicant?: string; category?: string; description?: string; applieddate?: string; statuscurrent?: string }

export async function fetchCalgaryDPs(lookbackDays: number, fetcher = getJSON): Promise<DpRow[]> {
  const out: DpRow[] = [];
  const where = `applieddate >= '${isoDaysAgo(lookbackDays)}' AND applicant IS NOT NULL AND applicant != 'Non Business'`;
  for (let offset = 0; offset < 100_000; offset += 5000) {
    const url = `${URL_}?$select=permitnum,address,applicant,category,description,applieddate,statuscurrent`
      + `&$where=${encodeURIComponent(where)}&$order=permitnum&$limit=5000&$offset=${offset}`;
    const rows = await fetcher<DpRow[]>(url, { headers: socrataHeaders() });
    out.push(...rows);
    if (rows.length < 5000) break;
  }
  return out;
}

export async function enrichFromCalgaryDPs(opts: { lookbackDays?: number; rows?: DpRow[] } = {}) {
  const run = await pool.query("INSERT INTO enrichment_runs(kind) VALUES ('calgary_dp') RETURNING id");
  let matched = 0, found = 0, errors = 0, errorSample: string | null = null;
  try {
    const rows = opts.rows ?? (await fetchCalgaryDPs(opts.lookbackDays ?? 1095));
    const { rows: projects } = await pool.query<{ id: number; normalized_address: string }>(
      "SELECT id, normalized_address FROM projects WHERE city = 'Calgary'");
    const byKey = new Map(projects.map((p) => [p.normalized_address, p.id]));
    for (const r of rows) {
      const applicant = (r.applicant ?? "").trim();
      if (!applicant || SKIP.test(applicant) || !looksLikeCompany(applicant)) continue;
      // DP addresses can carry several locations; try each "; "-separated part
      for (const part of String(r.address ?? "").split(/\s*[;|]\s*/)) {
        const projectId = byKey.get(normalizeAddress(part).key);
        if (!projectId) continue;
        matched++;
        try {
          const added = await linkStakeholder(pool, projectId, {
            name: applicant, role: dpRole(applicant), source: "calgary_dp",
            source_url: `https://data.calgary.ca/resource/6933-unw5.json?permitnum=${encodeURIComponent(r.permitnum)}`,
            evidence: [`Development permit ${r.permitnum}`, r.category, r.applieddate ? `applied ${String(r.applieddate).slice(0, 10)}` : null]
              .filter(Boolean).join(" · "),
          });
          if (added) found++;
        } catch (e) {
          errors++; errorSample = errorSample ?? `${r.permitnum}: ${(e as Error).message}`;
        }
      }
    }
    console.log(`[calgary-dp] ${rows.length} applications with a business applicant, ${matched} matched a project, ${found} new stakeholder links`);
  } catch (e) {
    errors++; errorSample = (e as Error).message;
    console.error(`[calgary-dp] failed: ${(e as Error).message}`);
  }
  await pool.query("UPDATE enrichment_runs SET finished_at=now(), projects=$2, found=$3, errors=$4, error_sample=$5 WHERE id=$1",
    [run.rows[0].id, matched, found, errors, errorSample]);
  return { matched, found, errors };
}
