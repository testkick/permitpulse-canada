-- B2B contact enrichment for stakeholders (company -> website/phone -> decision-maker contacts).
-- Additive only: every new column is nullable or has a default, so ingestion is unaffected.

DO $$ BEGIN
  CREATE TYPE enrichment_status AS ENUM ('pending', 'in_progress', 'enriched', 'partial', 'not_found', 'failed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE stakeholders ADD COLUMN IF NOT EXISTS enrichment_status      enrichment_status NOT NULL DEFAULT 'pending';
ALTER TABLE stakeholders ADD COLUMN IF NOT EXISTS enriched_at            TIMESTAMPTZ;
ALTER TABLE stakeholders ADD COLUMN IF NOT EXISTS enrichment_started_at  TIMESTAMPTZ;   -- lock for in_progress
ALTER TABLE stakeholders ADD COLUMN IF NOT EXISTS enrichment_source      TEXT;          -- e.g. 'google_places+website+hunter', 'dedupe', 'manual'
ALTER TABLE stakeholders ADD COLUMN IF NOT EXISTS confidence_score       INT CHECK (confidence_score BETWEEN 0 AND 100);
ALTER TABLE stakeholders ADD COLUMN IF NOT EXISTS linkedin_url           TEXT;          -- company page
ALTER TABLE stakeholders ADD COLUMN IF NOT EXISTS domain                 TEXT;
ALTER TABLE stakeholders ADD COLUMN IF NOT EXISTS business_address       TEXT;
ALTER TABLE stakeholders ADD COLUMN IF NOT EXISTS contacts_json          JSONB NOT NULL DEFAULT '[]';
  -- [{ full_name, title, email, phone, linkedin_url, email_verified, source, kind: 'person'|'inbox' }]
ALTER TABLE stakeholders ADD COLUMN IF NOT EXISTS company_key            TEXT;          -- normalized name for cross-role dedupe
ALTER TABLE stakeholders ADD COLUMN IF NOT EXISTS enrich_city            TEXT;
ALTER TABLE stakeholders ADD COLUMN IF NOT EXISTS manual_fields          TEXT[] NOT NULL DEFAULT '{}';

CREATE INDEX IF NOT EXISTS stakeholders_company_key_idx ON stakeholders (company_key, enrich_city);
CREATE INDEX IF NOT EXISTS stakeholders_enrichment_status_idx ON stakeholders (enrichment_status);

-- One row per enrichment attempt: what ran, what it cost, what it found. Drives the daily paid-call cap.
CREATE TABLE IF NOT EXISTS contact_enrichment_log (
  id              BIGSERIAL PRIMARY KEY,
  stakeholder_id  BIGINT REFERENCES stakeholders(id) ON DELETE CASCADE,
  started_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at     TIMESTAMPTZ,
  status          TEXT,
  providers       TEXT[] NOT NULL DEFAULT '{}',
  paid_calls      INT NOT NULL DEFAULT 0,
  steps           JSONB NOT NULL DEFAULT '[]',
  error           TEXT
);
CREATE INDEX IF NOT EXISTS contact_enrichment_log_day_idx ON contact_enrichment_log (started_at);
