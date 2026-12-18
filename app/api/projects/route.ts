import { citiesForFilter } from "@/lib/regions";
import { NextRequest, NextResponse } from "next/server";
import { q } from "@/lib/db";
import { currentUserId } from "@/lib/user";
import { PRODUCTS, SPEND_COLUMN, type Product } from "@/lib/segmentation";

export const dynamic = "force-dynamic";
const SCALES = ["single_family", "multi_family", "big_building"];
const STATUSES = ["applied", "in_review", "issued", "completed"];
const SCOPES = ["ground_up", "tenant_improvement", "renovation_addition"];
const LIMIT = 2500;

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const limit = Math.min(LIMIT, Math.max(1, Number(sp.get("limit")) || LIMIT));
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, v: unknown) => { params.push(v); where.push(sql.replace("?", `$${params.length}`)); };

  const scales = (sp.get("scale") ?? "").split(",").filter((s) => SCALES.includes(s));
  if (scales.length) add("p.scale_category = ANY(?::scale_category[])", scales);
  const city = sp.get("city");
  if (city) add("p.city = ANY(?::text[])", citiesForFilter(city));
  const stage = sp.get("stage");
  if (stage && STATUSES.includes(stage)) add("p.status = ?::project_status", stage);
  const minValue = Number(sp.get("minValue") ?? 0);
  if (minValue > 0) add("p.declared_value_cad >= ?", minValue);
  const recent = Number(sp.get("recentDays") ?? 0);
  if (recent > 0) add("p.last_updated_at >= now() - (? || ' days')::interval", String(recent));
  const scopes = (sp.get("scope") ?? "").split(",").filter((s) => SCOPES.includes(s));
  if (scopes.length) add("p.work_scope = ANY(?::work_scope[])", scopes);
  if (sp.get("repeat") === "1") {
    where.push(`EXISTS (SELECT 1 FROM project_stakeholders ps2 JOIN ss ss2 ON ss2.stakeholder_id = ps2.stakeholder_id
                        WHERE ps2.project_id = p.id AND ss2.is_repeat_builder)`);
  }
  const productParam = sp.get("product");
  const product = PRODUCTS.includes(productParam as Product) ? (productParam as Product) : null;
  if (product) add("p.target_trades @> ARRAY[?]::text[]", product);
  const bbox = sp.get("bbox")?.split(",").map(Number); // west,south,east,north
  if (bbox?.length === 4 && bbox.every(Number.isFinite)) {
    add("p.lng >= ?", bbox[0]); add("p.lat >= ?", bbox[1]); add("p.lng <= ?", bbox[2]); add("p.lat <= ?", bbox[3]);
  }

  // Product mode: biggest estimated spend for that category first, unknown values last
  const order = product
    ? `p.${SPEND_COLUMN[product]} DESC NULLS LAST, p.last_updated_at DESC`
    : `p.last_updated_at DESC, p.declared_value_cad DESC NULLS LAST`;

  const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
  // Repeat-builder stats computed once per request, not once per project row
  const withSs = "WITH ss AS MATERIALIZED (SELECT stakeholder_id, is_repeat_builder FROM stakeholder_stats)";
  params.push(currentUserId());
  const uid = `$${params.length}`;
  const rows = await q(
    `${withSs}
     SELECT p.id, p.normalized_address, p.city, p.province, p.postal_code, p.lat, p.lng, p.scale_category, p.work_type, p.status,
            p.declared_value_cad::float8 AS declared_value_cad, p.dwelling_units, p.storeys, p.last_updated_at,
            p.work_scope, p.build_phase, p.target_trades,
            json_build_object(
              'windows_doors', p.spend_windows_doors::float8, 'flooring_tile', p.spend_flooring_tile::float8,
              'lighting', p.spend_lighting::float8, 'interior_doors_millwork', p.spend_interior_doors_millwork::float8) AS spend,
            (now()::date - p.last_updated_at::date) AS days_since_update,
            (SELECT count(*)::int FROM permits pe WHERE pe.project_id = p.id) AS permit_count,
            COALESCE((SELECT json_agg(json_build_object(
                        'role', s.role, 'company_name', s.company_name, 'contact_name', s.contact_name,
                        'phone', s.phone, 'email', s.email, 'is_repeat_builder', COALESCE(ss.is_repeat_builder, false), 'source', ps.source))
                      FROM project_stakeholders ps JOIN stakeholders s ON s.id = ps.stakeholder_id
                      LEFT JOIN ss ON ss.stakeholder_id = s.id
                      WHERE ps.project_id = p.id), '[]') AS stakeholders,
            l.stage AS lead_stage
     FROM projects p
     LEFT JOIN leads_tracking l ON l.project_id = p.id AND l.user_id = ${uid}
     ${whereSql}
     ORDER BY ${order}
     LIMIT ${limit}`,
    params,
  );
  const [{ total }] = await q<{ total: number }>(`${withSs} SELECT count(*)::int AS total FROM projects p ${whereSql}`, params.slice(0, -1));
  const cities = await q<{ city: string; n: number }>("SELECT city, count(*)::int AS n FROM projects GROUP BY city ORDER BY city");
  return NextResponse.json({
    projects: rows.map((r: any) => ({ ...r, roles: Array.from(new Set(r.stakeholders.map((s: any) => s.role))) })),
    total, limit, cities,
  });
}
