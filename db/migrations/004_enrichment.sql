-- Stakeholder enrichment beyond the building permit: city development applications and web search.
-- Additive only. Existing links default to source 'permit'.

ALTER TYPE stakeholder_role ADD VALUE IF NOT EXISTS 'developer';

ALTER TABLE project_stakeholders ADD COLUMN IF NOT EXISTS source      TEXT NOT NULL DEFAULT 'permit'; -- permit | calgary_dp | web
ALTER TABLE project_stakeholders ADD COLUMN IF NOT EXISTS source_url  TEXT;
ALTER TABLE project_stakeholders ADD COLUMN IF NOT EXISTS evidence    TEXT;   -- short excerpt / reference that names the company
ALTER TABLE project_stakeholders ADD COLUMN IF NOT EXISTS confidence  TEXT;   -- high | medium (web only)

ALTER TABLE projects ADD COLUMN IF NOT EXISTS web_enriched_at     TIMESTAMPTZ;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS web_enrichment_note TEXT;

CREATE TABLE IF NOT EXISTS enrichment_runs (
  id            BIGSERIAL PRIMARY KEY,
  kind          TEXT NOT NULL,             -- calgary_dp | web
  started_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at   TIMESTAMPTZ,
  projects      INT DEFAULT 0,
  found         INT DEFAULT 0,
  searches      INT DEFAULT 0,
  input_tokens  INT DEFAULT 0,
  output_tokens INT DEFAULT 0,
  errors        INT DEFAULT 0,
  error_sample  TEXT
);
