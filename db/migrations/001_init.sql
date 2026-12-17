-- PermitPulse Canada — core schema
-- Works on stock Postgres (Railway's default). If PostGIS is available
-- (e.g. Railway's PostGIS template or Supabase), 002_postgis.sql adds a
-- geography column + GIST index; queries fall back to lat/lng btree otherwise.

DO $$ BEGIN
  CREATE TYPE scale_category AS ENUM ('single_family', 'multi_family', 'big_building');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE work_type AS ENUM ('new_construction', 'renovation', 'addition', 'demolition');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE project_status AS ENUM ('applied', 'in_review', 'issued', 'completed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE permit_category AS ENUM ('building', 'electrical', 'plumbing', 'mechanical', 'demolition');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE stakeholder_role AS ENUM ('owner', 'architect', 'designer', 'general_contractor',
    'sub_electrical', 'sub_mechanical', 'sub_plumbing');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE lead_stage AS ENUM ('new', 'contacted', 'quoting', 'won', 'ignored');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS projects (
  id                  BIGSERIAL PRIMARY KEY,
  normalized_address  TEXT NOT NULL,
  city                TEXT NOT NULL,
  province            CHAR(2) NOT NULL,
  postal_code         TEXT,
  lat                 DOUBLE PRECISION,
  lng                 DOUBLE PRECISION,
  scale_category      scale_category,
  work_type           work_type,
  status              project_status NOT NULL DEFAULT 'applied',
  declared_value_cad  NUMERIC(14,2),
  dwelling_units      INT,
  floor_area_sqm      NUMERIC(12,2),
  storeys             INT,
  classification_source TEXT,          -- 'llm' | 'rules' | 'manual'
  first_seen_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (city, normalized_address)
);
CREATE INDEX IF NOT EXISTS projects_filter_idx ON projects (city, scale_category, status, last_updated_at DESC);
CREATE INDEX IF NOT EXISTS projects_value_idx  ON projects (declared_value_cad);
CREATE INDEX IF NOT EXISTS projects_latlng_idx ON projects (lat, lng);

-- Every raw address string we've seen resolve to a project (dedupe audit trail / "address history")
CREATE TABLE IF NOT EXISTS project_addresses (
  id            BIGSERIAL PRIMARY KEY,
  project_id    BIGINT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  raw_address   TEXT NOT NULL,
  source        TEXT NOT NULL,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (project_id, raw_address)
);

CREATE TABLE IF NOT EXISTS permits (
  id                       BIGSERIAL PRIMARY KEY,
  project_id               BIGINT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  source                   TEXT NOT NULL,          -- adapter id, e.g. 'toronto'
  municipal_permit_number  TEXT NOT NULL,
  permit_category          permit_category NOT NULL,
  status                   project_status,
  raw_description          TEXT,
  applied_date             DATE,
  issued_date              DATE,
  source_url               TEXT,
  raw_json                 JSONB,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (source, municipal_permit_number, permit_category)
);
CREATE INDEX IF NOT EXISTS permits_project_idx ON permits (project_id, issued_date);

CREATE TABLE IF NOT EXISTS stakeholders (
  id            BIGSERIAL PRIMARY KEY,
  name_key      TEXT NOT NULL,                 -- lowercased, punctuation/suffix-stripped company or person name
  company_name  TEXT,
  contact_name  TEXT,
  role          stakeholder_role NOT NULL,
  phone         TEXT,
  email         TEXT,
  website       TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (name_key, role)
);

CREATE TABLE IF NOT EXISTS project_stakeholders (
  project_id                BIGINT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  stakeholder_id            BIGINT NOT NULL REFERENCES stakeholders(id) ON DELETE CASCADE,
  first_detected_permit_id  BIGINT REFERENCES permits(id) ON DELETE SET NULL,
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, stakeholder_id)
);

CREATE TABLE IF NOT EXISTS leads_tracking (
  id          BIGSERIAL PRIMARY KEY,
  project_id  BIGINT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL,
  stage       lead_stage NOT NULL DEFAULT 'new',
  notes       TEXT,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (project_id, user_id)
);

-- Geocoder cache so re-ingesting the same address never re-bills the geocoder
CREATE TABLE IF NOT EXISTS geocode_cache (
  query        TEXT PRIMARY KEY,
  lat          DOUBLE PRECISION,
  lng          DOUBLE PRECISION,
  postal_code  TEXT,
  provider     TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ingest_runs (
  id           BIGSERIAL PRIMARY KEY,
  source       TEXT NOT NULL,
  mode         TEXT NOT NULL,
  started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at  TIMESTAMPTZ,
  fetched      INT DEFAULT 0,
  new_projects INT DEFAULT 0,
  merged       INT DEFAULT 0,
  errors       INT DEFAULT 0,
  error_sample TEXT
);
