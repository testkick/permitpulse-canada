import { NextRequest, NextResponse } from "next/server";
import { q } from "@/lib/db";
import { currentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";
const SCALES = ["single_family", "multi_family", "big_building"];
const STATUSES = ["applied", "in_review", "issued", "completed"];

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, v: unknown) => { params.push(v); where.push(sql.replace("?", `$${params.length}`)); };

  const scales = (sp.get("scale") ?? "").split(",").filter((s) => SCALES.includes(s));
  if (scales.length) add("p.scale_category = ANY(?::scale_category[])", scales);
  const city = sp.get("city");
  if (city) add("p.city = ?", city);
  const stage = sp.get("stage");
  if (stage && STATUSES.includes(stage)) add("p.status = ?::project_status", stage);
  const minValue = Number(sp.get("minValue") ?? 0);
  if (minValue > 0) add("p.declared_value_cad >= ?", minValue);
  const recent = Number(sp.get("recentDays") ?? 0);
  if (recent > 0) add("p.last_updated_at >= now() - (? || ' days')::interval", String(recent));
  const bbox = sp.get("bbox")?.split(",").map(Number); // west,south,east,north
  if (bbox?.length === 4 && bbox.every(Number.isFinite)) {
    add("p.lng >= ?", bbox[0]); add("p.lat >= ?", bbox[1]); add("p.lng <= ?", bbox[2]); add("p.lat <= ?", bbox[3]);
  }

  params.push(currentUserId());
  const uid = `$${params.length}`;
  const rows = await q(
    `SELECT p.id, p.normalized_address, p.city, p.province, p.postal_code, p.lat, p.lng, p.scale_category, p.work_type, p.status,
            p.declared_value_cad::float8 AS declared_value_cad, p.dwelling_units, p.storeys, p.last_updated_at,
            (now()::date - p.last_updated_at::date) AS days_since_update,
            (SELECT count(*)::int FROM permits pe WHERE pe.project_id = p.id) AS permit_count,
            COALESCE((SELECT array_agg(DISTINCT s.role::text) FROM project_stakeholders ps JOIN stakeholders s ON s.id = ps.stakeholder_id
                      WHERE ps.project_id = p.id), '{}') AS roles,
            l.stage AS lead_stage
     FROM projects p
     LEFT JOIN leads_tracking l ON l.project_id = p.id AND l.user_id = ${uid}
     ${where.length ? "WHERE " + where.join(" AND ") : ""}
     ORDER BY p.last_updated_at DESC, p.declared_value_cad DESC NULLS LAST
     LIMIT 1000`,
    params,
  );
  const cities = await q<{ city: string; n: number }>("SELECT city, count(*)::int AS n FROM projects GROUP BY city ORDER BY city");
  return NextResponse.json({ projects: rows, cities });
}
