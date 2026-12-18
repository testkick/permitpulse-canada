// Web-search enrichment: for multi-family and big-building projects where the permit names no
// GC / architect / developer, ask Claude (with its server-side web_search tool) who is behind the
// address. Guardrails:
//   - companies only; private individuals are never stored
//   - every company must cite a URL that the search actually returned (no invented sources)
//   - hard caps on projects and searches per run; usage is logged to enrichment_runs
//   - results are marked source='web' and never overwrite permit-sourced stakeholders
import { pool } from "../../lib/db";
import { linkStakeholder, looksLikeCompany, type FoundStakeholder } from "./link";

/** "Jane Doe", "J. Smith", "Mary-Ann O'Brien": a person's name, not a company. */
export function looksLikePerson(name: string) {
  const n = name.trim();
  if (looksLikeCompany(n)) return false;
  return /^[A-Z][a-zA-Z'’-]+(\s+[A-Z]\.?)?\s+[A-Z][a-zA-Z'’-]+$/.test(n) || /^[A-Z]\.\s*[A-Z][a-z]+$/.test(n);
}

/** Pull the {"stakeholders": ...} object out of an answer that may have prose or a code fence around it. */
export function extractJson(text: string): any | null {
  const starts = [text.lastIndexOf('{"stakeholders"'), text.lastIndexOf("{\n"), text.indexOf("{")].filter((i) => i >= 0);
  for (const start of starts) {
    for (let end = text.lastIndexOf("}"); end > start; end = text.lastIndexOf("}", end - 1)) {
      try { return JSON.parse(text.slice(start, end + 1)); } catch { /* keep shrinking */ }
    }
  }
  return null;
}
import type { StakeholderRole } from "../types";

const ROLES: StakeholderRole[] = ["developer", "owner", "general_contractor", "architect", "designer"];
const PROVINCE_NAME: Record<string, string> = { BC: "British Columbia", ON: "Ontario", AB: "Alberta", QC: "Quebec" };

const SYSTEM = `You research Canadian construction projects for a building-materials sales tool.
Use web search to find the COMPANIES behind the project at the given address: developer/owner company,
general contractor, architect, interior designer.

Rules:
- Companies only. Never name private individuals, homeowners or employees.
- Only report a company if a page you found explicitly ties it to THIS address or this named project.
  A company that merely operates nearby, or a past project at a different address, does not count.
- Good sources: developer or builder project pages, architect portfolios, news articles, city planning /
  rezoning / development-application pages, construction-industry news. Ignore resale listings.
- Do not repeat companies listed under "already_known".
- If nothing reliable turns up, return an empty list. An empty answer is better than a guess.

Finish with ONLY this JSON (no prose, no code fence):
{"stakeholders":[{"name":"...","role":"developer|owner|general_contractor|architect|designer",
"website":"example.com or null","source_url":"https://... (a page from your search results)",
"evidence":"short quote (max 150 chars) from that page naming the company and the project",
"confidence":"high|medium"}],"notes":"one short line"}`;

export interface Candidate {
  id: number; normalized_address: string; city: string; province: string; postal_code: string | null;
  scale_category: string; dwelling_units: number | null; storeys: number | null; declared_value_cad: number | null;
  descriptions: string[]; known: string[];
}

type ApiCall = (body: unknown) => Promise<any>;

const defaultCall: ApiCall = async (body) => {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY!, "anthropic-version": "2023-06-01" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`anthropic ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
};

const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };

/** Parse and validate the model's answer against the URLs the search actually returned. */
export function validateFindings(finalText: string, returnedUrls: Set<string>): { kept: Omit<FoundStakeholder, "source">[]; dropped: string[] } {
  const dropped: string[] = [];
  const parsed = extractJson(finalText);
  if (!parsed) return { kept: [], dropped: ["unparseable answer"] };
  const hosts = new Set([...returnedUrls].map(host));
  const kept: Omit<FoundStakeholder, "source">[] = [];
  for (const s of Array.isArray(parsed?.stakeholders) ? parsed.stakeholders : []) {
    const name = String(s?.name ?? "").trim();
    const url = String(s?.source_url ?? "");
    if (!name) continue;
    if (!ROLES.includes(s.role)) { dropped.push(`${name}: role ${s.role}`); continue; }
    if (!["high", "medium"].includes(s.confidence)) { dropped.push(`${name}: confidence ${s.confidence}`); continue; }
    // Two capitalized words could be a person or a firm ("Bentall Kennedy", "Hope Mission"): a company website settles it
    if (looksLikePerson(name) && !s.website) { dropped.push(`${name}: looks like a person`); continue; }
    if (!returnedUrls.has(url) && !hosts.has(host(url))) { dropped.push(`${name}: source not in search results`); continue; }
    kept.push({
      name, role: s.role, website: s.website ? String(s.website).replace(/^https?:\/\//, "").replace(/\/$/, "") : null,
      source_url: url, evidence: s.evidence ? String(s.evidence).slice(0, 200) : null, confidence: s.confidence,
    });
  }
  return { kept, dropped };
}

export async function researchProject(c: Candidate, opts: { call?: ApiCall; model?: string; maxSearches?: number } = {}) {
  const call = opts.call ?? defaultCall;
  const messages: any[] = [{
    role: "user",
    content: JSON.stringify({
      // Unnumbered planning sites are keyed "STREET · SITE lat,lng": say that plainly to the researcher
      address: `${c.normalized_address.replace(/\s·\sSITE\s(.*)$/, " (unnumbered site near $1)")}, ${c.city}, ${c.province}${c.postal_code ? " " + c.postal_code : ""}`,
      project: {
        scale: c.scale_category, dwelling_units: c.dwelling_units, storeys: c.storeys,
        declared_value_cad: c.declared_value_cad, permit_descriptions: c.descriptions.slice(0, 3),
      },
      already_known: c.known,
    }),
  }];
  const urls = new Set<string>();
  let searches = 0, inTok = 0, outTok = 0, finalText = "";
  for (let turn = 0; turn < 5; turn++) {
    const res = await call({
      model: opts.model ?? process.env.ENRICH_MODEL ?? "claude-haiku-5-5",
      max_tokens: 3000,
      system: SYSTEM,
      tools: [{
        type: "web_search_20250305", name: "web_search", max_uses: opts.maxSearches ?? 3,
        user_location: { type: "approximate", city: c.city, region: PROVINCE_NAME[c.province] ?? c.province, country: "CA", timezone: "America/Vancouver" },
      }],
      messages,
    });
    inTok += res.usage?.input_tokens ?? 0;
    outTok += res.usage?.output_tokens ?? 0;
    searches += res.usage?.server_tool_use?.web_search_requests ?? 0;
    for (const b of res.content ?? []) {
      if (b.type === "web_search_tool_result" && Array.isArray(b.content)) for (const r of b.content) if (r.url) urls.add(r.url);
      if (b.type === "text") for (const cit of b.citations ?? []) if (cit.url) urls.add(cit.url);
    }
    // With citations, one answer arrives as many text blocks; join them back without separators
    finalText = (res.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
    if (res.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: res.content }); // long search turn: continue it
  }
  // Fallback: the model answered in prose. Convert it to the JSON shape with a cheap tool-less call.
  // Validation below still requires every source URL to be one the search actually returned.
  if (!extractJson(finalText) && finalText.trim()) {
    const fix = await call({
      model: opts.model ?? process.env.ENRICH_MODEL ?? "claude-haiku-5-5",
      max_tokens: 1000,
      system: "Convert the research notes into JSON exactly in this shape and output nothing else: " +
        '{"stakeholders":[{"name":"","role":"developer|owner|general_contractor|architect|designer","website":null,"source_url":"","evidence":"","confidence":"high|medium"}],"notes":""}. ' +
        "Only include companies the notes explicitly tie to the project, with the URL the notes give for each. Never add anything not in the notes.",
      messages: [{ role: "user", content: finalText.slice(0, 8000) }],
    });
    inTok += fix.usage?.input_tokens ?? 0;
    outTok += fix.usage?.output_tokens ?? 0;
    const fixed = (fix.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
    if (extractJson(fixed)) finalText = fixed;
  }
  const { kept, dropped } = validateFindings(finalText, urls);
  if (dropped.includes("unparseable answer")) console.warn(`[web-enrich] unparseable answer for ${c.normalized_address}: ${finalText.slice(0, 240).replace(/\s+/g, " ")}`);
  return { kept, dropped, searches, inTok, outTok };
}

export async function enrichFromWeb(opts: { maxProjects?: number; maxSearches?: number; minValue?: number; call?: ApiCall } = {}) {
  if (!process.env.ANTHROPIC_API_KEY && !opts.call) { console.log("[web-enrich] skipped: no ANTHROPIC_API_KEY"); return null; }
  const maxProjects = opts.maxProjects ?? Number(process.env.ENRICH_WEB_MAX_PROJECTS ?? 25);
  const maxSearches = opts.maxSearches ?? Number(process.env.ENRICH_WEB_MAX_SEARCHES ?? 75);
  const minValue = opts.minValue ?? Number(process.env.ENRICH_WEB_MIN_VALUE ?? 1_000_000);

  // Biggest open multi-family / big-building projects still missing a GC or an architect/developer.
  // Projects already researched are retried after 30 days only if the GC is still unknown.
  const { rows: cands } = await pool.query<Candidate>(
    `WITH roles AS (
       SELECT ps.project_id, array_agg(DISTINCT s.role::text) AS roles, array_agg(DISTINCT s.company_name) AS names
       FROM project_stakeholders ps JOIN stakeholders s ON s.id = ps.stakeholder_id GROUP BY ps.project_id)
     SELECT p.id, p.normalized_address, p.city, p.province, p.postal_code, p.scale_category::text, p.dwelling_units, p.storeys,
            p.declared_value_cad::float8 AS declared_value_cad,
            COALESCE((SELECT array_agg(pe.raw_description) FROM permits pe WHERE pe.project_id = p.id AND pe.raw_description IS NOT NULL), '{}') AS descriptions,
            COALESCE(r.names, '{}') AS known
     FROM projects p LEFT JOIN roles r ON r.project_id = p.id
     WHERE p.scale_category IN ('multi_family', 'big_building')
       AND p.declared_value_cad >= $1
       AND COALESCE(p.build_phase::text, '') <> 'completed'
       AND COALESCE(array_length(p.target_trades, 1), 0) > 0
       AND NOT (COALESCE(r.roles, '{}') @> ARRAY['general_contractor'] AND COALESCE(r.roles, '{}') && ARRAY['architect', 'developer', 'owner'])
       AND (p.web_enriched_at IS NULL
            OR p.web_enrichment_note LIKE '%unparseable answer%'
            OR (p.web_enriched_at < now() - interval '30 days' AND NOT COALESCE(r.roles, '{}') @> ARRAY['general_contractor']))
     ORDER BY p.declared_value_cad DESC
     LIMIT $2`,
    [minValue, maxProjects],
  );

  const run = await pool.query("INSERT INTO enrichment_runs(kind) VALUES ('web') RETURNING id");
  let done = 0, found = 0, searches = 0, inTok = 0, outTok = 0, errors = 0, errorSample: string | null = null;
  for (const c of cands) {
    if (searches >= maxSearches) { console.log(`[web-enrich] search budget reached (${searches})`); break; }
    try {
      const r = await researchProject(c, { call: opts.call, maxSearches: Math.min(3, maxSearches - searches) });
      searches += r.searches; inTok += r.inTok; outTok += r.outTok; done++;
      let added = 0;
      for (const s of r.kept) if (await linkStakeholder(pool, c.id, { ...s, source: "web" })) added++;
      found += added;
      const note = `${added} added${r.dropped.length ? `; dropped: ${r.dropped.join("; ")}` : ""}`.slice(0, 500);
      await pool.query("UPDATE projects SET web_enriched_at = now(), web_enrichment_note = $2 WHERE id = $1", [c.id, note]);
      console.log(`[web-enrich] ${c.normalized_address}, ${c.city}: ${r.searches} searches, ${note}`);
    } catch (e) {
      errors++; errorSample = errorSample ?? `${c.normalized_address}: ${(e as Error).message}`;
      console.error(`[web-enrich] ${c.normalized_address}: ${(e as Error).message}`);
      if (/anthropic (400|401|403)/.test((e as Error).message)) break; // config problem: stop, don't burn the run
    }
  }
  await pool.query(
    "UPDATE enrichment_runs SET finished_at=now(), projects=$2, found=$3, searches=$4, input_tokens=$5, output_tokens=$6, errors=$7, error_sample=$8 WHERE id=$1",
    [run.rows[0].id, done, found, searches, inTok, outTok, errors, errorSample],
  );
  console.log(`[web-enrich] ${cands.length} candidates, researched ${done}, ${found} stakeholder links added, ${searches} searches (~$${(searches * 0.01).toFixed(2)} search fees), ${inTok} in / ${outTok} out tokens, ${errors} errors`);
  return { candidates: cands.length, done, found, searches, errors };
}
