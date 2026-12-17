-- Supplier segmentation & lead prioritization.
-- Additive only: every new column is nullable (or generated), so the live ingest keeps working
-- before and after this runs, and before the backfill has classified anything.

DO $$ BEGIN
  CREATE TYPE work_scope AS ENUM ('ground_up', 'tenant_improvement', 'renovation_addition');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE build_phase AS ENUM ('applied_spec', 'issued_enclosure', 'rough_in_electrical', 'drywall_finishing', 'completed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Buyer-persona roles that permits occasionally name (matched from company names, e.g. "X Glass & Glazing")
ALTER TYPE stakeholder_role ADD VALUE IF NOT EXISTS 'glazing_sub';
ALTER TYPE stakeholder_role ADD VALUE IF NOT EXISTS 'flooring_sub';
ALTER TYPE stakeholder_role ADD VALUE IF NOT EXISTS 'millwork_sub';
ALTER TYPE stakeholder_role ADD VALUE IF NOT EXISTS 'procurement_manager';

ALTER TABLE projects ADD COLUMN IF NOT EXISTS work_scope     work_scope;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS build_phase    build_phase;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS phase_reason   TEXT;          -- human-readable basis, e.g. "Electrical permit filed"
ALTER TABLE projects ADD COLUMN IF NOT EXISTS target_trades  TEXT[];
ALTER TABLE projects ADD COLUMN IF NOT EXISTS segmented_at   TIMESTAMPTZ;

-- Estimated category spend, derived from declared value. NULL (shown as "Est. Spend Pending")
-- when the value is missing or zero, and for demolition-only projects. Windows/doors is 0 for TIs.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='projects' AND column_name='spend_windows_doors') THEN
    ALTER TABLE projects
      ADD COLUMN spend_windows_doors NUMERIC(14,2) GENERATED ALWAYS AS (
        CASE WHEN COALESCE(declared_value_cad, 0) <= 0 OR work_type = 'demolition' THEN NULL
             WHEN work_scope = 'tenant_improvement' THEN 0
             ELSE round(declared_value_cad * 0.06, 2) END) STORED,
      ADD COLUMN spend_flooring_tile NUMERIC(14,2) GENERATED ALWAYS AS (
        CASE WHEN COALESCE(declared_value_cad, 0) <= 0 OR work_type = 'demolition' THEN NULL
             ELSE round(declared_value_cad * 0.05, 2) END) STORED,
      ADD COLUMN spend_lighting NUMERIC(14,2) GENERATED ALWAYS AS (
        CASE WHEN COALESCE(declared_value_cad, 0) <= 0 OR work_type = 'demolition' THEN NULL
             ELSE round(declared_value_cad * 0.03, 2) END) STORED,
      ADD COLUMN spend_interior_doors_millwork NUMERIC(14,2) GENERATED ALWAYS AS (
        CASE WHEN COALESCE(declared_value_cad, 0) <= 0 OR work_type = 'demolition' THEN NULL
             ELSE round(declared_value_cad * 0.04, 2) END) STORED;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS projects_target_trades_idx ON projects USING GIN (target_trades);
CREATE INDEX IF NOT EXISTS projects_scope_phase_idx  ON projects (work_scope, build_phase);

-- Repeat builders: distinct projects with activity in the last 12 months, per stakeholder.
CREATE OR REPLACE VIEW stakeholder_stats AS
SELECT s.id AS stakeholder_id,
       count(DISTINCT ps.project_id) FILTER (WHERE p.last_updated_at >= now() - interval '12 months')::int AS repeat_builder_count,
       count(DISTINCT ps.project_id) FILTER (WHERE p.last_updated_at >= now() - interval '12 months') >= 3 AS is_repeat_builder
FROM stakeholders s
LEFT JOIN project_stakeholders ps ON ps.stakeholder_id = s.id
LEFT JOIN projects p ON p.id = ps.project_id
GROUP BY s.id;

CREATE INDEX IF NOT EXISTS project_stakeholders_stakeholder_idx ON project_stakeholders (stakeholder_id);
