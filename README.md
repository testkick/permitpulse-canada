# PermitPulse Canada

Finds and tracks active construction projects in major Canadian cities, built for building-material suppliers (flooring, windows, fixtures). Each permit from a city's open-data feed is matched to one **project** at its address. Every later trade permit (electrical, plumbing, mechanical) attaches to that project and adds the companies it names to the project's stakeholders.

- **Web**: Next.js 14 App Router, Tailwind, Leaflet with marker clustering (CARTO basemap, no token needed)
- **DB**: Postgres. Runs on stock Postgres (Railway's default). PostGIS is used automatically if the server has it.
- **Ingestion**: one adapter per city plus a normalization worker, run on a Railway cron schedule
- **Classification**: Claude (structured tool output) when `ANTHROPIC_API_KEY` is set, otherwise deterministic rules. Either way, hard numbers (units, storeys, floor area) override the label.

```
app/                      Next.js routes: dashboard + /api/projects, /api/projects/[id], /api/leads, /api/health
components/               FilterBar, ProjectCard, MapView (clustered), ProjectDrawer
db/migrations/            001_init.sql (schema), 002_postgis.sql (optional, auto-detected)
ingest/
  adapters/[city].ts      vancouver, toronto, calgary, edmonton, montreal: live API + mock fixture
  normalize/address.ts    Canadian address normalizer (units, ranges, EN/FR street types, accents)
  normalize/geocode.ts    Nominatim or Mapbox, cached in geocode_cache (only for feeds without coordinates)
  normalize/classify.ts   LLM prompt and tool schema, plus the rules fallback
  normalize/merge.ts      the worker: dedupe, merge, monotonic status, stakeholder upserts
  fixtures/*.json         demo rows in each city's native field shape
  pipeline.ts / run.ts    orchestration / cron entrypoint
scripts/                  migrate.ts, seed.ts
```

## Run locally

```bash
cp .env.example .env              # point DATABASE_URL at a local Postgres
npm install
npm run db:migrate && npm run db:seed
npm run dev                       # http://localhost:3000
npm test                          # address normalizer + classifier tests
npm run ingest:mock               # run all 5 adapters against fixtures (no network)
npm run ingest                    # live pull from the city APIs
```

## Deploy on Railway (from GitHub)

One repo, two services, one Postgres.

1. Push this repo to GitHub, then in Railway choose **New Project → Deploy from GitHub repo**. This creates the **web** service, which uses `railway.json`: build with `npm run build`, start with `npm start` (runs migrations, seeds demo data if the DB is empty, then starts Next), health check at `/api/health`.
2. **+ New → Database → PostgreSQL** (or the PostGIS template if you want spatial indexes).
3. On the web service, add the variable `DATABASE_URL = ${{Postgres.DATABASE_URL}}`. Then **Settings → Networking → Generate Domain**.
4. Add a second service from the **same repo**, named **ingest**. Under **Settings → Config-as-code**, set the file path to `/railway.ingest.json`. That gives it `npm run ingest` on the cron schedule `17 10 * * *` (03:17 Pacific) with no restarts, and the process exits when the run finishes.
5. Ingest service variables: `DATABASE_URL = ${{Postgres.DATABASE_URL}}`, plus optionally `ANTHROPIC_API_KEY`, `GEOCODER`/`MAPBOX_TOKEN`, `INGEST_CITIES`, `INGEST_LOOKBACK_DAYS`, `SOCRATA_APP_TOKEN`.
6. When you switch to real data, set `SEED_ON_EMPTY=false` on the web service. To clear out the demo rows, run `npx tsx scripts/migrate.ts --reset` once. It drops and recreates the schema. Then let the ingest cron fill it.

Railway variables must be attached to the specific service, not just created as shared variables, before they take effect.

## How dedupe and merge work

1. **Normalize** the raw address to a building-level key. `Unit 4 - 123 Main Street West`, `4-123 MAIN ST W` and `123 Main St W, Toronto ON` all become `123 MAIN ST W`. French forms (`1250, boul. René-Lévesque Ouest` → `1250 BOUL RENE-LEVESQUE O`), civic ranges and Edmonton's `4503 - 86 STREET NW` form are handled. Units are dropped on purpose, because suppliers sell to the building.
2. **Match** on `(city, normalized_address)`. If there's no match, fall back to a proximity match: same civic number within about 30 m, which catches spellings the normalizer misses.
3. **Classify** only when the permit is new or its description changed. Re-ingesting unchanged permits costs no LLM or geocoder calls.
4. **Merge monotonically**: status only moves forward (a new building permit after a demolition restarts it), value, units and area keep the maximum, and trade permits never overwrite the scale set by a building permit.
5. **Stakeholders**: names labelled in the source (Vancouver/Toronto/Calgary contractor fields) take priority, and names the LLM or rules extract from free text fill the gaps. Companies are deduped by a normalized name key plus role, and every raw address spelling is kept in `project_addresses`, which the drawer shows as the address history.

## Live connector notes (verify before relying on them)

| City | Source | Coordinates | Names in data |
|---|---|---|---|
| Vancouver | Opendatasoft `issued-building-permits` | yes | applicant, building contractor |
| Toronto | CKAN `building-permits-active-permits` | **no**, so it geocodes (cached) | builder name |
| Calgary | Socrata `c2es-76ed` | yes | applicant, contractor |
| Edmonton | Socrata `24uj-dj8v` | yes | none (published without applicant info) |
| Montreal | CKAN `permis-construction` resource `5232a72d…` | yes | none; French descriptions |

Field mappings were written against each portal's published schema but could not be live-tested from the build sandbox. Run `npm run ingest` once per city and check the `ingest_runs` table. Edmonton's floor area is assumed to be in square feet.

Nominatim's usage policy allows about 1 request per second with an identifying `GEOCODER_USER_AGENT`. For volume, switch to `GEOCODER=mapbox`.

**Contact details:** municipal feeds rarely include phone numbers or emails. The seed fixtures carry made-up contacts (`.example` domains, 555-01xx numbers) so the drawer can be demoed. In production, these fields fill in from enrichment you add later.

## Auth

`leads_tracking.user_id` currently comes from an anonymous per-browser cookie (`middleware.ts`, `lib/user.ts`). Swap `currentUserId()` for Clerk or similar when you add accounts.
