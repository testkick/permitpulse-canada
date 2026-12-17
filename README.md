# PermitPulse Canada

Finds and tracks active construction projects in major Canadian cities, built for building-material suppliers (flooring, windows, fixtures). Each permit from a city's open-data feed is matched to one **project** at its address. Every later trade permit (electrical, plumbing, mechanical) attaches to that project and adds the companies it names to the project's stakeholders.

- **Web**: Next.js 14 App Router, Tailwind, MapLibre GL with native clustering on OpenFreeMap vector tiles (free, no API key, no usage limits; override with `NEXT_PUBLIC_MAP_STYLE_URL`)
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

Live project: **permitpulse-canada** on Railway, deploying from `main` of this repo. One repo, two services, one Postgres. Service settings live in Railway (not in a `railway.json`, which would apply to both services):

| Service | Build | Start | Other |
|---|---|---|---|
| **web** | `npm run build` | `npm start` (migrate → seed if empty → `next start`) | healthcheck `/api/health`, public domain |
| **ingest** | `echo skip` | `npm run db:migrate && npm run ingest` | cron `17 10 * * *` (03:17 Pacific), restart policy NEVER |

Both have `DATABASE_URL = ${{Postgres.DATABASE_URL}}`. Optional on **ingest**: `ANTHROPIC_API_KEY`, `GEOCODER` / `MAPBOX_TOKEN`, `GEOCODER_USER_AGENT`, `INGEST_CITIES`, `INGEST_LOOKBACK_DAYS`, `SOCRATA_APP_TOKEN`.

Pushes to `main` redeploy both services. Production runs on live data only: **web** has `SEED_ON_EMPTY=false`, and **ingest** has `REMOVE_DEMO_DATA=true`, which deletes any demo-seed permits (and the projects they touched) before each run. That step does nothing once they're gone. For a local demo, leave `SEED_ON_EMPTY` unset.

## Supplier segmentation & lead prioritization

`lib/segmentation.ts` is a pure, deterministic rules module, used by both the ingest worker and the UI:

- **Work scope** (`ground_up` / `tenant_improvement` / `renovation_addition`): new-construction permits are ground-up. Explicit TI language ("tenant improvement", "TI", "fit-out", "réaménagement") is always a TI. Weaker cues ("interior alteration", "office", "retail") count as a TI only in a non-residential context, so a house's interior alteration stays a renovation. Demolition-only projects get no scope and no target trades.
- **Build phase**:
  - Applied with no issue date → `applied_spec`.
  - An electrical, plumbing or mechanical sub-permit → at least `rough_in_electrical`. Temporary-power and site-service permits don't count.
  - Otherwise, elapsed time since the building permit was issued, scaled by size and scope. For example, single-family rough-in starts at 90 days and finishing at 150; a tower takes 365 / 600 days; a TI takes 21 / 60.
  - `phase_reason` records which rule fired, and the drawer shows it.
- **Estimated spend**: generated columns `spend_windows_doors` (6%, or 0 for TIs), `spend_flooring_tile` (5%), `spend_interior_doors_millwork` (4%) and `spend_lighting` (3%) of declared value. They're NULL ("Est. Spend Pending") when the value is missing or zero.
- **Buy windows**:
  - Windows & doors: `issued_enclosure`, non-TI only.
  - Lighting: `applied_spec` or `rough_in_electrical`.
  - Flooring & tile: `drywall_finishing`, or `issued_enclosure` for TIs.
  - Interior doors: `drywall_finishing`.
- **Buyer persona**: each product has a priority list of roles. The first populated role wins, and a procurement manager is elevated for big buildings over $5M. Glazing, flooring and millwork subs are recognised from company names.
- **Repeat builders**: the `stakeholder_stats` view counts distinct projects active in the last 12 months. A count of 3 or more makes a company a repeat builder.

The ingest worker re-segments all projects after every run, because phases age with time. Rows are written only when something changed. To re-run the backfill by hand: `npm run backfill:segmentation`.

## Stakeholder enrichment (who's behind projects the permit doesn't name)

Runs at the end of every live ingest, after segmentation:

1. **Calgary development permits** (`ingest/enrich/calgary-dp.ts`, data.calgary.ca `6933-unw5`). A development permit names its applicant, usually the developer or their architect, months before the building permit. Applications are matched to projects by normalized address. Calgary's "Non Business" applicants, individuals' names, surveyors and permit expediters are skipped. Links are stored with `source='calgary_dp'`. Disable with `ENRICH_CALGARY_DP=false`.
2. **Web research** (`ingest/enrich/web.ts`): Claude plus the server-side `web_search` tool, for open multi-family and big-building projects of at least `ENRICH_WEB_MIN_VALUE` ($1M) that are still missing a GC or an architect/developer. Biggest projects go first.
   - **Companies only.** Private individuals are never stored.
   - **Every company must cite a page the search actually returned.** Uncited or made-up sources are dropped, and the reason is written to `projects.web_enrichment_note`.
   - **Hard caps per run:** `ENRICH_WEB_MAX_PROJECTS` (25) and `ENRICH_WEB_MAX_SEARCHES` (75). At $10 per 1,000 searches plus tokens, that's at most about $1 of search fees a day.
   - **Retries:** a project is researched once, then again after 30 days only if the GC is still unknown.
   - **Storage:** links get `source='web'` plus the source URL, a short evidence quote and a confidence level. The drawer shows them as "Found online · verify".
   - **Settings:** model via `ENRICH_MODEL` (default `claude-haiku-5-5`). Turn it off with `ENRICH_WEB=false`.

Enrichment never overwrites or duplicates a company the permit already names. Every run is logged in `enrichment_runs`: projects, links found, searches and tokens.

## Contact enrichment (company → website/phone → decision-makers)

`lib/enrichment.ts`: a waterfall that runs when someone clicks **Find Contact** in the project drawer (`POST /api/stakeholders/:id/enrich`), or in batches (`POST /api/stakeholders/enrich-batch`: up to 10 pending stakeholders, repeat builders first).

| Step | Provider | Key | Cost |
|---|---|---|---|
| 0. Cache / dedupe | Own DB: 30-day cache per stakeholder; same company (normalized name + city) already enriched under another record gets copied | none | free |
| 1. Company lookup | Google Places Text Search (website, phone, address) | `GOOGLE_PLACES_API_KEY` | 1,000 free calls/month (Enterprise SKU), then paid |
| 1b. Fallback | Claude + web search (domain only; must be a URL the search returned) | `ANTHROPIC_API_KEY` | ~2¢/company; `ENRICH_CLAUDE_FALLBACK=false` to disable |
| 2. Company website | Homepage + contact/about/team pages; respects robots.txt; on-domain emails, phones, LinkedIn company page | none | free |
| 3. Decision-makers | Hunter domain search, then Apollo search + reveal (reveals capped by `ENRICH_APOLLO_MAX_REVEALS`, default 2) | `HUNTER_API_KEY`, `APOLLO_API_KEY` | Hunter free: 50 credits/month; Apollo: free plan credits |

Contacts are ranked by the role's priority titles (e.g. GC: Estimator, Project Manager, Owner, President, Purchasing). Up to 3 people are kept, people whose titles don't match are dropped, and up to 2 role inboxes (estimating@, info@) are kept too. Results go into `stakeholders.contacts_json` with `enrichment_status`, `confidence_score`, `domain`, `linkedin_url` and `business_address`. Every attempt is logged in `contact_enrichment_log`.

**Protections**
- **Hand edits win:** fields edited by hand (`PATCH /api/stakeholders/:id`) are recorded in `manual_fields` and never overwritten.
- **One run at a time** per stakeholder.
- **Daily cap** on runs that call paid providers: `ENRICH_CONTACT_DAILY_LIMIT`, default 50.
- **Write access:** write endpoints only accept requests from the site itself (same Origin) or with `x-admin-token: $ADMIN_TOKEN`.
- **Site password:** set `APP_PASSWORD` to put the whole site behind a password. Recommended, because this stores people's work emails and phone numbers.
- **No LinkedIn scraping:** profile links only come from the providers.

**Outreach:** Canada's anti-spam law (CASL) applies to commercial email. Contact details published on a company's site without a "no solicitation" notice generally allow role-relevant messages under implied consent; bought lists don't. Keep an unsubscribe in every message.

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
