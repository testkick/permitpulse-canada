// Shared write path for stakeholders found outside the building permit.
// A link that already exists (e.g. the permit named the same company) is never overwritten,
// so permit data always wins over enrichment.
import type { PoolClient, Pool } from "pg";
import { stakeholderKey } from "../normalize/merge";
import type { StakeholderRole } from "../types";

export interface FoundStakeholder {
  name: string;
  role: StakeholderRole;
  website?: string | null;
  source: "calgary_dp" | "web";
  source_url: string;
  evidence?: string | null;
  confidence?: "high" | "medium" | null;
}

const COMPANY = /\b(inc|incorporated|ltd|ltée|ltee|limited|corp|corporation|llp|lp|co|company|group|homes|developments?|construction|constructors?|builders?|building|architect\w*|architecture|design\w*|properties|property|holdings|capital|ventures|consult\w*|engineering|studio|partners|partnership|realty|investments?|contracting|contractors?|management|projects?|communities|living|residential|enterprises|associates|planning)\b/i;

/** Companies only: we never store private individuals found online or on development applications. */
export function looksLikeCompany(name: string) {
  return COMPANY.test(name) || /\d{5,}/.test(name); // numbered companies, e.g. "1560467 BC LTD"
}

export async function linkStakeholder(db: Pool | PoolClient, projectId: number, s: FoundStakeholder): Promise<boolean> {
  const key = stakeholderKey(s.name);
  if (key.length < 3) return false;
  const st = await db.query(
    `INSERT INTO stakeholders (name_key, company_name, role, website)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (name_key, role) DO UPDATE SET website = COALESCE(stakeholders.website, EXCLUDED.website)
     RETURNING id`,
    [key, s.name.trim(), s.role, s.website ?? null],
  );
  // Same company already linked to this project under a different role? Don't add a duplicate.
  const dup = await db.query(
    `SELECT 1 FROM project_stakeholders ps JOIN stakeholders x ON x.id = ps.stakeholder_id
     WHERE ps.project_id = $1 AND x.name_key = $2 LIMIT 1`,
    [projectId, key],
  );
  if (dup.rowCount) return false;
  const ins = await db.query(
    `INSERT INTO project_stakeholders (project_id, stakeholder_id, source, source_url, evidence, confidence, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, now()) ON CONFLICT (project_id, stakeholder_id) DO NOTHING`,
    [projectId, st.rows[0].id, s.source, s.source_url, s.evidence?.slice(0, 300) ?? null, s.confidence ?? null],
  );
  return (ins.rowCount ?? 0) > 0;
}
