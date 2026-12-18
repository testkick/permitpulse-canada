// The normalization worker: RawPermit -> projects / permits / stakeholders, idempotently.
//
// 1. Normalize the address to a building-level key.
// 2. Find the project by (city, key). If none, fall back to a proximity match
//    (same civic number within ~30 m) to catch spelling variants the normalizer missed.
// 3. Classify (LLM or rules) only when the permit is new or its description changed.
// 4. Upsert project fields monotonically: status only moves forward, value/units/area keep
//    the max, and trade permits never overwrite the scale set by a building permit.
// 5. Upsert the permit, the raw address alias, and every stakeholder + link.
import type { PoolClient } from "pg";
import { CITY_PROVINCE, type Classification, type ProjectStatus, type RawParty, type RawPermit, type StakeholderRole } from "../types";
import { normalizeAddress } from "./address";
import { geocode } from "./geocode";
import { classify, roleFromName } from "./classify";

const toInt = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? null : Math.round(v));
const STATUS_RANK: Record<ProjectStatus, number> = { applied: 0, in_review: 1, issued: 2, completed: 3 };

export function stakeholderKey(name: string) {
  return name
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\b(inc|ltd|ltee|corp|corporation|limited|llp|co|company)\b\.?/g, " ")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export interface MergeResult { projectId: number; createdProject: boolean; createdPermit: boolean; skipped: boolean }

/**
 * Greenfield planning sites often have a street but no civic number yet ("Harkins Dr", "Bronte and Upper Middle").
 * When the source gives the parcel's location, key the project on street + rounded location (~100 m),
 * so every application on that parcel lands on one project. The app shows only the street part.
 */
export const SITE_MARK = " · SITE ";
export function siteKey(street: string, p: Pick<RawPermit, "category" | "lat" | "lng">): string | null {
  if (p.category !== "planning" || p.lat == null || p.lng == null || !/[A-Z]/.test(street)) return null;
  return `${street}${SITE_MARK}${p.lat.toFixed(3)},${p.lng.toFixed(3)}`;
}

export async function mergePermit(db: PoolClient, p: RawPermit, opts: { offline: boolean; allowLLM: boolean }): Promise<MergeResult> {
  const province = CITY_PROVINCE[p.city];
  if (!province) throw new Error(`unknown city ${p.city}`);
  const addr = normalizeAddress(p.raw_address);
  if (addr.key && !/^\d/.test(addr.key)) addr.key = siteKey(addr.key, p) ?? addr.key;
  if (!addr.key || !/^\d/.test(addr.key) && !addr.key.includes(SITE_MARK)) throw new Error(`unusable address "${p.raw_address}"`);

  // The status we store: the source's, or inferred from dates when the source's text didn't map.
  const status: ProjectStatus = p.status ?? (p.issued_date ? "issued" : "applied");

  // Is this an unchanged re-delivery of a permit we already have? Then skip the expensive bits.
  const prior = await db.query(
    `SELECT id, project_id FROM permits
     WHERE source=$1 AND municipal_permit_number=$2
       AND raw_description IS NOT DISTINCT FROM $3::text AND status = $4::project_status
     LIMIT 1`,
    [p.source, p.permit_number, p.description ?? null, status],
  );
  if (prior.rowCount) {
    return { projectId: prior.rows[0].project_id, createdProject: false, createdPermit: false, skipped: true };
  }

  // ---- find project
  let project = (await db.query("SELECT * FROM projects WHERE city=$1 AND normalized_address=$2", [p.city, addr.key])).rows[0];

  let lat = p.lat ?? null, lng = p.lng ?? null, postal = p.postal_code ?? addr.postal_code;
  if (!project && (lat == null || lng == null)) {
    const g = await geocode(db, addr.key, p.city, province, { offline: opts.offline });
    if (g) { lat = g.lat; lng = g.lng; postal = postal ?? g.postal_code; }
  }
  if (!project && lat != null && lng != null) {
    const civic = addr.key.split(" ")[0];
    const near = await db.query(
      `SELECT * FROM projects WHERE city=$1 AND split_part(normalized_address,' ',1)=$2
         AND lat BETWEEN $3-0.0003 AND $3+0.0003 AND lng BETWEEN $4-0.0004 AND $4+0.0004 LIMIT 1`,
      [p.city, civic, lat, lng],
    );
    project = near.rows[0];
  }

  const c: Classification = await classify(p, { allowLLM: opts.allowLLM });
  const activity = p.issued_date ?? p.applied_date ?? null;
  const isBuilding = c.permit_category === "building";
  let createdProject = false;
  if (!project) {
    const ins = await db.query(
      `INSERT INTO projects (normalized_address, city, province, postal_code, lat, lng, scale_category, work_type, status,
         declared_value_cad, dwelling_units, floor_area_sqm, storeys, classification_source, first_seen_at, last_updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, COALESCE($15::timestamptz, now()), COALESCE($15::timestamptz, now()))
       RETURNING *`,
      [addr.key, p.city, province, postal, lat, lng, c.scale_category, c.work_type, status,
       isBuilding || c.permit_category === "demolition" ? p.declared_value_cad ?? null : null,
       toInt(c.dwelling_units), p.floor_area_sqm ?? null, toInt(c.storeys), c.source, activity],
    );
    project = ins.rows[0];
    createdProject = true;
  } else {
    // Status only moves forward — except a new building permit after a demolition starts a fresh lifecycle.
    const restart = isBuilding && project.work_type === "demolition" && c.work_type !== "demolition";
    const nextStatus = restart || STATUS_RANK[status] > STATUS_RANK[project.status as ProjectStatus] ? status : project.status;
    // A trade permit on an existing project only bumps activity/status; a building permit can (re)set scale.
    await db.query(
      `UPDATE projects SET
         status = $2::project_status,
         scale_category = CASE WHEN $3 OR scale_category IS NULL THEN $4::scale_category ELSE scale_category END,
         work_type = CASE WHEN $3 OR work_type IS NULL THEN $5::work_type ELSE work_type END,
         declared_value_cad = CASE WHEN $3 THEN NULLIF(GREATEST(COALESCE(declared_value_cad,0), COALESCE($6::numeric,0)), 0) ELSE declared_value_cad END,
         dwelling_units = GREATEST(dwelling_units, $7::int), floor_area_sqm = GREATEST(floor_area_sqm, $8::numeric), storeys = GREATEST(storeys, $9::int),
         postal_code = COALESCE(postal_code, $10::text), lat = COALESCE(lat, $11::float8), lng = COALESCE(lng, $12::float8),
         classification_source = CASE WHEN $3 THEN $13::text ELSE classification_source END,
         first_seen_at = LEAST(first_seen_at, COALESCE($14::timestamptz, first_seen_at)),
         last_updated_at = GREATEST(last_updated_at, COALESCE($14::timestamptz, now()))
       WHERE id = $1`,
      [project.id, nextStatus, isBuilding, c.scale_category, c.work_type, p.declared_value_cad ?? null,
       toInt(c.dwelling_units), p.floor_area_sqm ?? null, toInt(c.storeys), postal, lat, lng, c.source, activity],
    );
  }

  // ---- permit
  const permit = await db.query(
    `INSERT INTO permits (project_id, source, municipal_permit_number, permit_category, status, raw_description,
       applied_date, issued_date, source_url, raw_json)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     ON CONFLICT (source, municipal_permit_number, permit_category) DO UPDATE SET
       status = EXCLUDED.status, raw_description = EXCLUDED.raw_description, issued_date = EXCLUDED.issued_date,
       raw_json = EXCLUDED.raw_json, updated_at = now()
     RETURNING id, (xmax = 0) AS inserted`,
    [project.id, p.source, p.permit_number, c.permit_category, status, p.description ?? null,
     p.applied_date ?? null, p.issued_date ?? null, p.source_url ?? null, JSON.stringify(p.raw ?? {})],
  );
  const permitId: number = permit.rows[0].id;

  await db.query(
    `INSERT INTO project_addresses (project_id, raw_address, source, first_seen_at)
     VALUES ($1,$2,$3, COALESCE($4::timestamptz, now())) ON CONFLICT DO NOTHING`,
    [project.id, p.raw_address.trim(), p.source, activity],
  );

  // ---- stakeholders: labelled source parties win; extracted names fill gaps
  const parties: RawParty[] = [...(p.parties ?? [])];
  for (const s of c.stakeholders) {
    if (!parties.some((x) => stakeholderKey(x.name) === stakeholderKey(s.name))) parties.push({ name: s.name, role: s.role, contact_name: s.contact_name ?? undefined });
  }
  for (const party of parties) {
    const role: StakeholderRole | null = party.role ?? roleFromName(party.name, c.permit_category);
    const key = stakeholderKey(party.name);
    if (!role || key.length < 2) continue;
    const st = await db.query(
      `INSERT INTO stakeholders (name_key, company_name, contact_name, role, phone, email, website)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (name_key, role) DO UPDATE SET
         contact_name = COALESCE(stakeholders.contact_name, EXCLUDED.contact_name),
         phone = COALESCE(stakeholders.phone, EXCLUDED.phone),
         email = COALESCE(stakeholders.email, EXCLUDED.email),
         website = COALESCE(stakeholders.website, EXCLUDED.website)
       RETURNING id`,
      [key, party.name.trim(), party.contact_name ?? null, role, party.phone ?? null, party.email ?? null, party.website ?? null],
    );
    await db.query(
      `INSERT INTO project_stakeholders (project_id, stakeholder_id, first_detected_permit_id, updated_at)
       VALUES ($1,$2,$3, now()) ON CONFLICT (project_id, stakeholder_id) DO UPDATE SET updated_at = now()`,
      [project.id, st.rows[0].id, permitId],
    );
  }

  return { projectId: project.id, createdProject, createdPermit: !!permit.rows[0].inserted, skipped: false };
}
