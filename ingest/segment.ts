// Applies lib/segmentation.ts to stored projects. Idempotent: rows are written only when
// something changed. Runs after every ingest (phases age with time, so all open projects are
// re-evaluated, not just the ones touched) and from scripts/backfill-segmentation.ts.
import { pool } from "../lib/db";
import { classifyProject, type SegProject } from "../lib/segmentation";

export async function segmentProjects(opts: { batchSize?: number; ids?: number[]; log?: boolean } = {}) {
  const batchSize = opts.batchSize ?? 500;
  let lastId = 0, scanned = 0, changed = 0;
  for (;;) {
    const { rows } = await pool.query(
      `SELECT p.id, p.scale_category, p.work_type, p.status, p.declared_value_cad::float8 AS declared_value_cad,
              p.work_scope, p.build_phase, p.phase_reason, p.target_trades,
              COALESCE(json_agg(json_build_object(
                'permit_category', pe.permit_category, 'status', pe.status, 'raw_description', pe.raw_description,
                'applied_date', pe.applied_date, 'issued_date', pe.issued_date)) FILTER (WHERE pe.id IS NOT NULL), '[]') AS permits
       FROM projects p LEFT JOIN permits pe ON pe.project_id = p.id
       WHERE p.id > $1 ${opts.ids ? "AND p.id = ANY($3)" : ""}
       GROUP BY p.id ORDER BY p.id LIMIT $2`,
      opts.ids ? [lastId, batchSize, opts.ids] : [lastId, batchSize],
    );
    if (!rows.length) break;
    lastId = rows[rows.length - 1].id;
    scanned += rows.length;

    const updates = rows.flatMap((r) => {
      const s = classifyProject(r as SegProject);
      const same = r.work_scope === s.work_scope && r.build_phase === s.build_phase && r.phase_reason === s.phase_reason
        && JSON.stringify(r.target_trades ?? null) === JSON.stringify(s.target_trades);
      return same ? [] : [{ id: r.id, ...s }];
    });
    if (updates.length) {
      await pool.query(
        `UPDATE projects p SET work_scope = u.work_scope::work_scope, build_phase = u.build_phase::build_phase,
                phase_reason = u.phase_reason, target_trades = u.target_trades, segmented_at = now()
         FROM jsonb_to_recordset($1::jsonb) AS u(id bigint, work_scope text, build_phase text, phase_reason text, target_trades text[])
         WHERE p.id = u.id`,
        [JSON.stringify(updates)],
      );
      changed += updates.length;
    }
    if (opts.log) console.log(`[segment] scanned ${scanned}, updated ${changed}`);
  }
  return { scanned, changed };
}
