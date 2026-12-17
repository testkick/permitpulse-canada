-- Optional: enable PostGIS when the server has it. No-op on stock Postgres.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'postgis') THEN
    CREATE EXTENSION IF NOT EXISTS postgis;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_name = 'projects' AND column_name = 'geog') THEN
      EXECUTE 'ALTER TABLE projects ADD COLUMN geog geography(Point, 4326)
               GENERATED ALWAYS AS (CASE WHEN lat IS NULL OR lng IS NULL THEN NULL
               ELSE ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography END) STORED';
      EXECUTE 'CREATE INDEX IF NOT EXISTS projects_geog_idx ON projects USING GIST (geog)';
    END IF;
    RAISE NOTICE 'PostGIS enabled';
  ELSE
    RAISE NOTICE 'PostGIS not available - using lat/lng columns only';
  END IF;
END $$;
