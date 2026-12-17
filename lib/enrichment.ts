// B2B contact enrichment waterfall for stakeholders.
//
//   0. Cache & dedupe   enriched in the last 30 days? return it. Same company (normalized name + city)
//                       already enriched under another record/role? copy it. No external calls.
//   1. Company lookup   website domain, main phone, business address.
//                       Google Places (GOOGLE_PLACES_API_KEY; 1,000 free Enterprise calls/month)
//                       -> fallback: Claude web search (ANTHROPIC_API_KEY; ~2¢), domain only, must be a returned URL
//   2. Company website  free: fetch the homepage + contact/about/team pages (robots.txt respected) for
//                       on-domain emails, phones and the LinkedIn company page.
//   3. Decision-makers  Hunter domain search (HUNTER_API_KEY; free plan 50 credits/month)
//                       -> Apollo search + reveal (APOLLO_API_KEY; reveals cost credits, capped)
//
// Protections: providers without a key are skipped; fields a user edited by hand are never
// overwritten; one in-flight run per stakeholder; a daily cap on runs that call paid providers.

import { pool } from "./db";

// ---------------------------------------------------------------- types

export type EnrichmentStatus = "pending" | "in_progress" | "enriched" | "partial" | "not_found" | "failed";
export interface Contact {
  full_name: string | null;
  title: string | null;
  email: string | null;
  phone: string | null;
  linkedin_url: string | null;
  email_verified: boolean;
  source: string;
  kind: "person" | "inbox";
}
interface Step { provider: string; ok: boolean; paid: boolean; note: string; error?: boolean }
type Fetch = typeof fetch;

// ---------------------------------------------------------------- normalization

const SUFFIXES = /\b(inc|incorporated|ltd|ltée|ltee|limited|corp|corporation|co|company|llp|lp|plc|ulc|the)\b\.?/g;
const SYNONYMS: [RegExp, string][] = [
  [/\belec(t|trical)?\b\.?/g, "electric"],
  [/\bmech(anical)?\b\.?/g, "mechanical"],
  [/\bconst(r|ruction)?\b\.?/g, "construction"],
  [/\bbros\b\.?/g, "brothers"],
  [/\bplbg\b\.?/g, "plumbing"],
  [/\bdev(t|elopments?)\b\.?/g, "development"],
  [/\bsvcs?\b\.?|\bservices\b/g, "service"],
  [/\bintl\b\.?/g, "international"],
  [/&/g, " and "],
];

/** Normalized company name for dedupe: "ABC Elec. Ltd." and "ABC Electrical Inc" -> "abc electric". */
export function companyKey(name: string): string {
  let s = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  s = s.replace(/\(the\)/g, " ").replace(/\bdba\b.*$/, " "); // "X DBA: Y" -> keep the legal name part
  for (const [re, to] of SYNONYMS) s = s.replace(re, to);
  return s.replace(SUFFIXES, " ").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}

const nameTokens = (s: string) => new Set(companyKey(s).split(" ").filter((t) => t.length > 1));
/** Share of the company's name tokens found in the candidate's name (0..1). */
export function nameSimilarity(company: string, candidate: string) {
  const a = nameTokens(company), b = nameTokens(candidate);
  if (!a.size) return 0;
  let hit = 0;
  a.forEach((t) => { if (b.has(t)) hit++; });
  return hit / a.size;
}

export function hostOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try { return new URL(/^https?:\/\//.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, "").toLowerCase(); } catch { return null; }
}

const SOCIAL_OR_DIRECTORY = /(^|\.)(facebook|instagram|linkedin|twitter|x|youtube|yelp|houzz|homestars|yellowpages|canada411|bbb|google|bing|tiktok|pinterest|indeed|glassdoor|opencorporates|zoominfo|apollo|rocketreach|bizapedia|wikipedia|duckduckgo)\.[a-z.]+$/;
export const isCompanySite = (host: string | null) => !!host && !SOCIAL_OR_DIRECTORY.test(host);

// ---------------------------------------------------------------- titles by role

export const ROLE_TITLES: Record<string, string[]> = {
  general_contractor: ["Estimator", "Project Manager", "Owner", "President", "Purchasing"],
  architect: ["Principal", "Project Architect", "Interior Designer", "Specifier"],
  designer: ["Principal", "Project Architect", "Interior Designer", "Specifier"],
  sub_electrical: ["Owner", "Estimator", "Project Manager"],
  sub_mechanical: ["Owner", "Estimator", "Project Manager"],
  sub_plumbing: ["Owner", "Estimator", "Project Manager"],
  flooring_sub: ["Owner", "Estimator", "Project Manager"],
  glazing_sub: ["Owner", "Estimator", "Project Manager"],
  millwork_sub: ["Owner", "Estimator", "Project Manager"],
  developer: ["Development Manager", "Project Manager", "President", "Owner", "Purchasing"],
  owner: ["Development Manager", "Project Manager", "President", "Owner", "Purchasing"],
  procurement_manager: ["Procurement", "Purchasing", "Buyer", "Estimator"],
};
export const titlesFor = (role: string) => ROLE_TITLES[role] ?? ["Owner", "President", "Estimator", "Project Manager"];

/** Lower is better; Infinity if the title matches nothing on the role's list. */
export function titleRank(title: string | null | undefined, role: string): number {
  if (!title) return Infinity;
  const t = title.toLowerCase();
  const list = titlesFor(role);
  for (let i = 0; i < list.length; i++) {
    const want = list[i].toLowerCase();
    if (t.includes(want) || (want === "owner" && /\b(co-?founder|founder|ceo)\b/.test(t)) || (want === "purchasing" && /\bprocurement|buyer\b/.test(t))) return i;
  }
  return Infinity;
}

// Role-based inboxes worth calling a supplier rep's attention to, best first
const INBOX_PRIORITY = ["estimating", "estimates", "bids", "bid", "tenders", "quotes", "purchasing", "procurement", "projects", "sales", "office", "admin", "info", "contact", "hello"];
export function inboxRank(email: string) {
  const local = email.split("@")[0].toLowerCase();
  const i = INBOX_PRIORITY.findIndex((p) => local === p || local.startsWith(p));
  return i < 0 ? INBOX_PRIORITY.length : i;
}
const NOREPLY = /^(no-?reply|donotreply|privacy|careers|jobs|hr|webmaster|abuse|postmaster|unsubscribe)/i;

/** Pick at most 3 people (by title priority, verified first) and 2 inboxes (estimating > info...). */
export function rankContacts(contacts: Contact[], role: string): Contact[] {
  const seen = new Set<string>();
  const uniq = contacts.filter((c) => {
    const k = (c.email ?? `${c.full_name}|${c.phone}`).toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const sorted = uniq.filter((c) => c.kind === "person")
    .sort((a, b) => titleRank(a.title, role) - titleRank(b.title, role) || Number(b.email_verified) - Number(a.email_verified));
  // Only buyers whose title is on the role's list; if none match, keep the single best person rather than nothing
  const matching = sorted.filter((c) => titleRank(c.title, role) !== Infinity);
  const people = (matching.length ? matching : sorted.slice(0, 1)).slice(0, 3);
  const inboxes = uniq.filter((c) => c.kind === "inbox" && c.email)
    .sort((a, b) => inboxRank(a.email!) - inboxRank(b.email!))
    .slice(0, 2);
  return [...people, ...inboxes];
}

// ---------------------------------------------------------------- website parsing (free step)

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /(?:\+?1[\s.-]?)?\(?([2-9]\d{2})\)?[\s.-]?(\d{3})[\s.-]?(\d{4})(?!\d)/g;

export function formatPhone(raw: string): string | null {
  const d = raw.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : null;
}

/** Extract on-domain emails, phones, the LinkedIn company page and contact-ish links from one HTML page. */
export function parseCompanyPage(html: string, domain: string, pageUrl: string) {
  const emails = new Set<string>();
  const phones = new Set<string>();
  const links = new Set<string>();
  let linkedin: string | null = null;

  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ");
  for (const m of text.matchAll(/mailto:([^"'?>\s]+)/gi)) emails.add(decodeURIComponent(m[1]).toLowerCase());
  for (const m of text.replace(/<[^>]+>/g, " ").matchAll(EMAIL_RE)) emails.add(m[0].toLowerCase());
  for (const m of text.matchAll(/tel:([+\d().\s-]{7,})/gi)) { const p = formatPhone(m[1]); if (p) phones.add(p); }
  for (const m of text.replace(/<[^>]+>/g, " ").matchAll(PHONE_RE)) { const p = formatPhone(m[0]); if (p) phones.add(p); }
  const li = text.match(/https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/company\/[A-Za-z0-9_%.-]+/i);
  if (li) linkedin = li[0].replace(/\/$/, "");

  for (const m of text.matchAll(/href=["']([^"'#]+)["']/gi)) {
    try {
      const u = new URL(m[1], pageUrl);
      if (/^https?:$/.test(u.protocol) && hostOf(u.href) === domain && /contact|about|team|people|staff|leadership|our-company|estimat/i.test(u.pathname)) links.add(u.origin + u.pathname);
    } catch { /* ignore */ }
  }
  const onDomain = [...emails].filter((e) => {
    const h = e.split("@")[1] ?? "";
    return (h === domain || h.endsWith(`.${domain}`)) && !NOREPLY.test(e) && !/\.(png|jpe?g|gif|svg|webp)$/i.test(e);
  });
  return { emails: onDomain, phones: [...phones], linkedin, links: [...links] };
}

/** Minimal robots.txt check for the "*" group. */
export function robotsAllows(robots: string, path: string): boolean {
  let applies = false;
  const disallow: string[] = [];
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const [k, ...rest] = line.split(":");
    const v = rest.join(":").trim();
    if (/^user-agent$/i.test(k)) applies = v === "*";
    else if (applies && /^disallow$/i.test(k) && v) disallow.push(v);
  }
  return !disallow.some((d) => path.startsWith(d));
}

async function getText(f: Fetch, url: string, timeoutMs = 8000): Promise<string | null> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await f(url, { signal: ctl.signal, redirect: "follow", headers: { "user-agent": process.env.ENRICH_USER_AGENT ?? "PermitPulseBot/0.1 (+https://github.com/testkick/permitpulse-canada)", accept: "text/html,*/*;q=0.5" } });
    if (!res.ok) return null;
    const body = await res.text();
    return body.slice(0, 1_500_000);
  } catch { return null; } finally { clearTimeout(t); }
}

export async function scrapeWebsite(domain: string, f: Fetch = fetch) {
  const base = `https://${domain}`;
  const robots = (await getText(f, `${base}/robots.txt`, 5000)) ?? "";
  const pages = [`${base}/`];
  const out = { emails: new Set<string>(), phones: new Set<string>(), linkedin: null as string | null, pagesRead: 0 };
  for (let i = 0; i < pages.length && i < 4; i++) {
    const url = pages[i];
    if (!robotsAllows(robots, new URL(url).pathname)) continue;
    const html = await getText(f, url);
    if (!html) continue;
    out.pagesRead++;
    const p = parseCompanyPage(html, domain, url);
    p.emails.forEach((e) => out.emails.add(e));
    p.phones.forEach((x) => out.phones.add(x));
    out.linkedin = out.linkedin ?? p.linkedin;
    if (i === 0) {
      const guesses = [`${base}/contact`, `${base}/contact-us`, `${base}/about`];
      for (const l of [...p.links, ...guesses]) if (!pages.includes(l) && pages.length < 4) pages.push(l);
    }
  }
  return { emails: [...out.emails], phones: [...out.phones], linkedin: out.linkedin, pagesRead: out.pagesRead };
}

// ---------------------------------------------------------------- providers

interface CompanyInfo { domain: string | null; phone: string | null; address: string | null; linkedin: string | null; provider: string; strong: boolean }

export async function googlePlacesLookup(name: string, city: string, province: string, f: Fetch = fetch): Promise<CompanyInfo | null> {
  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key) return null;
  const res = await f("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "content-type": "application/json", "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": "places.id,places.displayName,places.websiteUri,places.nationalPhoneNumber,places.formattedAddress,places.businessStatus",
    },
    body: JSON.stringify({ textQuery: `${name} ${city} ${province}`, regionCode: "CA", pageSize: 3 }),
  });
  if (!res.ok) throw new Error(`places ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as any;
  const best = (j.places ?? [])
    .filter((p: any) => p.businessStatus !== "CLOSED_PERMANENTLY")
    .map((p: any) => ({ p, sim: nameSimilarity(name, p.displayName?.text ?? "") }))
    .sort((a: any, b: any) => b.sim - a.sim)[0];
  if (!best || best.sim < 0.6) return { domain: null, phone: null, address: null, linkedin: null, provider: "google_places", strong: false };
  const domain = hostOf(best.p.websiteUri);
  return {
    domain: isCompanySite(domain) ? domain : null,
    phone: best.p.nationalPhoneNumber ? formatPhone(best.p.nationalPhoneNumber) : null,
    address: best.p.formattedAddress ?? null, linkedin: null, provider: "google_places", strong: true,
  };
}

/** Fallback: Claude + web_search for the official website. The domain must be one the search returned. */
export async function claudeDomainLookup(name: string, city: string, province: string, f: Fetch = fetch): Promise<CompanyInfo | null> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key || process.env.ENRICH_CLAUDE_FALLBACK === "false") return null;
  const res = await f("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: process.env.ENRICH_MODEL ?? "claude-haiku-5-5",
      max_tokens: 800,
      tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 2, user_location: { type: "approximate", city, country: "CA" } }],
      system: "Find the official website of the named Canadian company (not a directory, social profile or listing). " +
        'Answer with ONLY JSON: {"website":"https://... or null","linkedin_company_url":"https://www.linkedin.com/company/... or null"}. ' +
        "Use null when unsure; a wrong company is worse than none.",
      messages: [{ role: "user", content: `${name}, ${city}, ${province}, Canada (construction industry)` }],
    }),
  });
  if (!res.ok) throw new Error(`anthropic ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as any;
  const returned = new Set<string>();
  for (const b of j.content ?? []) if (b.type === "web_search_tool_result" && Array.isArray(b.content)) for (const r of b.content) { const h = hostOf(r.url); if (h) returned.add(h); }
  const text = (j.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
  let parsed: any = null;
  try { parsed = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)); } catch { /* none */ }
  const domain = hostOf(parsed?.website);
  const li = typeof parsed?.linkedin_company_url === "string" && /linkedin\.com\/company\//.test(parsed.linkedin_company_url) ? parsed.linkedin_company_url : null;
  const ok = domain && isCompanySite(domain) && [...returned].some((h) => h === domain || h.endsWith(`.${domain}`));
  return { domain: ok ? domain : null, phone: null, address: null, linkedin: li && returned.has("linkedin.com") ? li : null, provider: "claude_web", strong: false };
}

export async function hunterContacts(domain: string, role: string, f: Fetch = fetch): Promise<Contact[] | null> {
  const key = process.env.HUNTER_API_KEY;
  if (!key) return null;
  const url = `https://api.hunter.io/v2/domain-search?domain=${encodeURIComponent(domain)}&limit=10&type=personal`;
  const res = await f(url, { headers: { "X-API-KEY": key } });
  if (!res.ok) throw new Error(`hunter ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as any;
  return (j.data?.emails ?? []).map((e: any): Contact => ({
    full_name: [e.first_name, e.last_name].filter(Boolean).join(" ") || null,
    title: e.position ?? null, email: e.value ?? null, phone: e.phone_number ? formatPhone(e.phone_number) ?? e.phone_number : null,
    linkedin_url: e.linkedin ? (/^https?:/.test(e.linkedin) ? e.linkedin : `https://www.linkedin.com/in/${e.linkedin}`) : null,
    email_verified: e.verification?.status === "valid", source: "hunter", kind: "person",
  })).filter((c: Contact) => c.full_name && c.email)
    // keep people whose title matches the role's list, best first; Hunter's free plan is the budget, so no reveals needed
    .sort((a: Contact, b: Contact) => titleRank(a.title, role) - titleRank(b.title, role));
}

export async function apolloContacts(domain: string, role: string, f: Fetch = fetch): Promise<{ contacts: Contact[]; reveals: number } | null> {
  const key = process.env.APOLLO_API_KEY;
  if (!key) return null;
  const headers = { "content-type": "application/json", "X-Api-Key": key };
  const search = await f("https://api.apollo.io/api/v1/mixed_people/api_search", {
    method: "POST", headers, body: JSON.stringify({ q_organization_domains_list: [domain], person_titles: titlesFor(role), per_page: 10 }),
  });
  if (!search.ok) throw new Error(`apollo search ${search.status}: ${(await search.text()).slice(0, 200)}`);
  const people = (((await search.json()) as any).people ?? []) as any[];
  const ranked = people.filter((p) => p.id).sort((a, b) => titleRank(a.title, role) - titleRank(b.title, role));
  // Reveals cost credits: only the best matches, capped
  const maxReveals = Number(process.env.ENRICH_APOLLO_MAX_REVEALS ?? 2);
  const out: Contact[] = [];
  let reveals = 0;
  for (const p of ranked.slice(0, maxReveals)) {
    const m = await f("https://api.apollo.io/api/v1/people/match", { method: "POST", headers, body: JSON.stringify({ id: p.id, reveal_personal_emails: false }) });
    reveals++;
    if (!m.ok) continue;
    const person = (((await m.json()) as any).person ?? {}) as any;
    if (!person.email) continue;
    out.push({
      full_name: person.name ?? [person.first_name, person.last_name].filter(Boolean).join(" "),
      title: person.title ?? p.title ?? null, email: person.email, phone: null, linkedin_url: person.linkedin_url ?? null,
      email_verified: person.email_status === "verified", source: "apollo", kind: "person",
    });
  }
  return { contacts: out, reveals };
}

// ---------------------------------------------------------------- scoring

export function confidence(company: CompanyInfo | null, phone: string | null, contacts: Contact[]): number {
  let s = 0;
  if (company?.domain) s += company.strong ? 30 : 20;
  if (phone) s += 15;
  if (contacts.some((c) => c.kind === "person" && c.email_verified)) s += 45;
  else if (contacts.some((c) => c.kind === "person")) s += 30;
  if (contacts.some((c) => c.kind === "inbox")) s += 10;
  return Math.min(100, s);
}

// ---------------------------------------------------------------- the waterfall

const CACHE_DAYS = 30;
const PAID_STEPS = new Set(["google_places", "claude_web", "hunter", "apollo"]);

export interface EnrichOptions { force?: boolean; fetchImpl?: Fetch }
export interface EnrichResult { status: EnrichmentStatus; cached?: boolean; copiedFrom?: number; capped?: boolean; steps: Step[]; stakeholder?: any }

async function stakeholderCity(id: number) {
  const { rows } = await pool.query(
    `SELECT p.city, p.province FROM project_stakeholders ps JOIN projects p ON p.id = ps.project_id
     WHERE ps.stakeholder_id = $1 GROUP BY p.city, p.province ORDER BY count(*) DESC LIMIT 1`, [id]);
  return rows[0] ?? { city: null, province: null };
}

export async function paidRunsToday(): Promise<number> {
  const { rows } = await pool.query(
    "SELECT count(*)::int n FROM contact_enrichment_log WHERE paid_calls > 0 AND started_at >= date_trunc('day', now() AT TIME ZONE 'America/Vancouver') AT TIME ZONE 'America/Vancouver'");
  return rows[0].n;
}

export async function enrichStakeholder(id: number, opts: EnrichOptions = {}): Promise<EnrichResult> {
  const f = opts.fetchImpl ?? fetch;
  const { rows: [s] } = await pool.query("SELECT * FROM stakeholders WHERE id = $1", [id]);
  if (!s) throw new Error("stakeholder not found");

  // 0a. 30-day cache: never pay twice for the same company within a month
  const fresh = s.enriched_at && Date.now() - new Date(s.enriched_at).getTime() < CACHE_DAYS * 86_400_000;
  if (fresh && !opts.force && s.enrichment_status !== "failed") return { status: s.enrichment_status, cached: true, steps: [], stakeholder: s };

  // one run at a time per stakeholder (stale locks expire after 5 minutes)
  const lock = await pool.query(
    `UPDATE stakeholders SET enrichment_status = 'in_progress', enrichment_started_at = now()
     WHERE id = $1 AND (enrichment_status <> 'in_progress' OR enrichment_started_at < now() - interval '5 minutes') RETURNING id`, [id]);
  if (!lock.rowCount) return { status: "in_progress", steps: [] };
  const prevStatus: EnrichmentStatus = s.enrichment_status === "in_progress" ? "pending" : s.enrichment_status;

  const steps: Step[] = [];
  const log = await pool.query("INSERT INTO contact_enrichment_log (stakeholder_id) VALUES ($1) RETURNING id", [id]);
  const key = companyKey(s.company_name ?? s.name_key);
  const { city, province } = await stakeholderCity(id);

  try {
    // 0b. Dedupe: same company + city already enriched (often the same firm under another role)
    const dup = await pool.query(
      `SELECT * FROM stakeholders WHERE id <> $1 AND company_key = $2 AND enrich_city IS NOT DISTINCT FROM $3
         AND enrichment_status IN ('enriched', 'partial') AND enriched_at > now() - interval '${CACHE_DAYS} days'
       ORDER BY confidence_score DESC NULLS LAST LIMIT 1`, [id, key, city]);
    if (dup.rowCount && !opts.force) {
      const d = dup.rows[0];
      steps.push({ provider: "dedupe", ok: true, paid: false, note: `copied from stakeholder ${d.id} (${d.company_name})` });
      const saved = await save(s, {
        domain: d.domain, website: d.website, phone: d.phone, business_address: d.business_address, linkedin_url: d.linkedin_url,
        contacts: d.contacts_json ?? [], confidence: d.confidence_score, status: d.enrichment_status, source: "dedupe", key, city,
      });
      await finishLog(log.rows[0].id, saved.enrichment_status, steps, null);
      return { status: saved.enrichment_status, copiedFrom: d.id, steps, stakeholder: saved };
    }

    // daily cap on runs that may call paid providers
    const cap = Number(process.env.ENRICH_CONTACT_DAILY_LIMIT ?? 50);
    if ((await paidRunsToday()) >= cap) {
      await pool.query("UPDATE stakeholders SET enrichment_status = $2 WHERE id = $1", [id, prevStatus]);
      await finishLog(log.rows[0].id, "capped", steps, `daily cap ${cap} reached`);
      return { status: prevStatus, capped: true, steps };
    }

    // 1. Company lookup
    let company: CompanyInfo | null = null;
    if (s.domain) {
      company = { domain: s.domain, phone: null, address: null, linkedin: null, provider: "existing", strong: true };
    } else if (s.website && isCompanySite(hostOf(s.website))) {
      company = { domain: hostOf(s.website), phone: null, address: null, linkedin: null, provider: "existing", strong: true };
    }
    for (const [name, fn] of [["google_places", googlePlacesLookup], ["claude_web", claudeDomainLookup]] as const) {
      if (company?.domain || !city) break;
      try {
        const r = await fn(s.company_name, city, province ?? "", f);
        if (r === null) { steps.push({ provider: name, ok: false, paid: false, note: "skipped: no API key" }); continue; }
        steps.push({ provider: name, ok: !!(r.domain || r.phone), paid: true, note: r.domain ? `website ${r.domain}` : r.phone ? `phone only` : "no confident match" });
        company = { ...r, phone: r.phone ?? company?.phone ?? null, address: r.address ?? company?.address ?? null };
      } catch (e) {
        steps.push({ provider: name, ok: false, paid: true, error: true, note: (e as Error).message.slice(0, 160) });
      }
    }

    // 2. Company website (free)
    const contacts: Contact[] = [];
    let phone = company?.phone ?? null;
    let linkedin = company?.linkedin ?? null;
    if (company?.domain) {
      const w = await scrapeWebsite(company.domain, f);
      steps.push({ provider: "website", ok: w.pagesRead > 0, paid: false, note: `${w.pagesRead} pages, ${w.emails.length} emails, ${w.phones.length} phones` });
      phone = phone ?? w.phones[0] ?? null;
      linkedin = linkedin ?? w.linkedin;
      for (const e of w.emails) contacts.push({ full_name: null, title: null, email: e, phone: null, linkedin_url: null, email_verified: false, source: "website", kind: "inbox" });
    }

    // 3. Decision-makers
    if (company?.domain) {
      try {
        const h = await hunterContacts(company.domain, s.role, f);
        if (h === null) steps.push({ provider: "hunter", ok: false, paid: false, note: "skipped: no API key" });
        else { steps.push({ provider: "hunter", ok: h.length > 0, paid: true, note: `${h.length} people` }); contacts.push(...h); }
      } catch (e) { steps.push({ provider: "hunter", ok: false, paid: true, error: true, note: (e as Error).message.slice(0, 160) }); }

      if (!contacts.some((c) => c.kind === "person")) {
        try {
          const a = await apolloContacts(company.domain, s.role, f);
          if (a === null) steps.push({ provider: "apollo", ok: false, paid: false, note: "skipped: no API key" });
          else { steps.push({ provider: "apollo", ok: a.contacts.length > 0, paid: true, note: `${a.contacts.length} people, ${a.reveals} reveals` }); contacts.push(...a.contacts); }
        } catch (e) { steps.push({ provider: "apollo", ok: false, paid: true, error: true, note: (e as Error).message.slice(0, 160) }); }
      }
    }

    const ranked = rankContacts(contacts, s.role);
    const hasPerson = ranked.some((c) => c.kind === "person");
    // "failed" = a provider errored and nothing was found (worth retrying); "not_found" = providers answered, nothing matched
    const allFailed = !company?.domain && !phone && !ranked.length && steps.some((x) => x.error) && !steps.some((x) => x.ok);
    const status: EnrichmentStatus = allFailed ? "failed"
      : hasPerson && (company?.domain || phone) ? "enriched"
      : company?.domain || phone || ranked.length ? "partial"
      : "not_found";
    const source = [company?.provider !== "existing" ? company?.provider : null, ...new Set(ranked.map((c) => c.source))].filter(Boolean).join("+") || null;
    const saved = await save(s, {
      domain: company?.domain ?? null, website: company?.domain ? `https://${company.domain}` : null, phone, business_address: company?.address ?? null,
      linkedin_url: linkedin, contacts: ranked, confidence: confidence(company, phone, ranked), status, source, key, city,
    });
    await finishLog(log.rows[0].id, status, steps, null);
    return { status, steps, stakeholder: saved };
  } catch (e) {
    await pool.query("UPDATE stakeholders SET enrichment_status = 'failed', enriched_at = now() WHERE id = $1", [id]);
    await finishLog(log.rows[0].id, "failed", steps, (e as Error).message);
    return { status: "failed", steps };
  }
}

/** Write results without touching fields a user edited by hand. */
async function save(s: any, r: {
  domain: string | null; website: string | null; phone: string | null; business_address: string | null; linkedin_url: string | null;
  contacts: Contact[]; confidence: number | null; status: EnrichmentStatus; source: string | null; key: string; city: string | null;
}) {
  const manual: string[] = s.manual_fields ?? [];
  const keep = (field: string, next: unknown) => (manual.includes(field) || s.enrichment_source === "manual" ? s[field] ?? next : next ?? s[field]);
  const { rows } = await pool.query(
    `UPDATE stakeholders SET domain = $2, website = $3, phone = $4, business_address = $5, linkedin_url = $6, contacts_json = $7,
       confidence_score = $8, enrichment_status = $9::enrichment_status,
       enrichment_source = CASE WHEN enrichment_source = 'manual' THEN 'manual' ELSE $10 END,
       company_key = $11, enrich_city = $12, enriched_at = now(), enrichment_started_at = NULL
     WHERE id = $1 RETURNING *`,
    [s.id, keep("domain", r.domain), keep("website", r.website), keep("phone", r.phone), keep("business_address", r.business_address),
     keep("linkedin_url", r.linkedin_url), JSON.stringify(r.contacts), r.confidence, r.status, r.source, r.key, r.city],
  );
  return rows[0];
}

async function finishLog(id: number, status: string, steps: Step[], error: string | null) {
  await pool.query(
    "UPDATE contact_enrichment_log SET finished_at = now(), status = $2, steps = $3, providers = $4, paid_calls = $5, error = $6 WHERE id = $1",
    [id, status, JSON.stringify(steps), steps.filter((x) => x.ok || x.paid).map((x) => x.provider), steps.filter((x) => x.paid && PAID_STEPS.has(x.provider)).length, error],
  );
}

/** Batch: pending stakeholders, repeat builders first (most projects first). */
export async function enrichBatch(opts: { limit?: number; repeatOnly?: boolean; fetchImpl?: Fetch } = {}) {
  const limit = Math.min(10, opts.limit ?? 10);
  const { rows } = await pool.query(
    `SELECT s.id FROM stakeholders s JOIN stakeholder_stats ss ON ss.stakeholder_id = s.id
     WHERE s.enrichment_status IN ('pending', 'failed') ${opts.repeatOnly === false ? "" : "AND ss.is_repeat_builder"}
     ORDER BY ss.is_repeat_builder DESC, ss.repeat_builder_count DESC, s.id LIMIT $1`, [limit]);
  const results: { id: number; status: EnrichmentStatus; capped?: boolean }[] = [];
  for (const r of rows) {
    const out = await enrichStakeholder(r.id, { fetchImpl: opts.fetchImpl });
    results.push({ id: r.id, status: out.status, capped: out.capped });
    if (out.capped) break;
  }
  return results;
}
