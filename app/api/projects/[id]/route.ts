import { NextResponse } from "next/server";
import { q } from "@/lib/db";
import { currentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const id = Number(params.id);
  if (!Number.isInteger(id)) return NextResponse.json({ error: "bad id" }, { status: 400 });
  const [project] = await q(
    `SELECT *, declared_value_cad::float8 AS declared_value_cad, floor_area_sqm::float8 AS floor_area_sqm,
            json_build_object(
              'windows_doors', spend_windows_doors::float8, 'flooring_tile', spend_flooring_tile::float8,
              'lighting', spend_lighting::float8, 'interior_doors_millwork', spend_interior_doors_millwork::float8) AS spend,
            (now()::date - last_updated_at::date) AS days_since_update FROM projects WHERE id = $1`, [id]);
  if (!project) return NextResponse.json({ error: "not found" }, { status: 404 });
  const [permits, stakeholders, addresses, lead] = await Promise.all([
    q(`SELECT id, source, municipal_permit_number, permit_category, status, raw_description, applied_date, issued_date, source_url, created_at
       FROM permits WHERE project_id = $1 ORDER BY COALESCE(issued_date, applied_date) DESC NULLS LAST, id DESC`, [id]),
    q(`SELECT s.id, s.company_name, s.contact_name, s.role, s.phone, s.email, s.website,
              s.enrichment_status, s.enriched_at, s.enrichment_source, s.confidence_score, s.linkedin_url, s.domain,
              s.business_address, s.contacts_json, s.manual_fields,
              ps.updated_at, pe.municipal_permit_number AS first_detected_permit,
              ps.source, ps.source_url, ps.evidence, ps.confidence,
              COALESCE(ss.repeat_builder_count, 0) AS repeat_builder_count, COALESCE(ss.is_repeat_builder, false) AS is_repeat_builder
       FROM project_stakeholders ps JOIN stakeholders s ON s.id = ps.stakeholder_id
       LEFT JOIN stakeholder_stats ss ON ss.stakeholder_id = s.id
       LEFT JOIN permits pe ON pe.id = ps.first_detected_permit_id
       WHERE ps.project_id = $1
       ORDER BY array_position(ARRAY['procurement_manager','owner','architect','designer','general_contractor','sub_electrical','sub_mechanical','sub_plumbing','glazing_sub','flooring_sub','millwork_sub']::stakeholder_role[], s.role)`, [id]),
    q(`SELECT raw_address, source, first_seen_at FROM project_addresses WHERE project_id = $1 ORDER BY first_seen_at`, [id]),
    q(`SELECT stage, notes, updated_at FROM leads_tracking WHERE project_id = $1 AND user_id = $2`, [id, currentUserId()]),
  ]);
  return NextResponse.json({ project, permits, stakeholders, addresses, lead: lead[0] ?? null });
}
