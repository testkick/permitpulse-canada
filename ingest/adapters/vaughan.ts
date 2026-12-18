// City of Vaughan — "Monthly Building Permit Issuance Report" PDFs (no API).
// Index: https://www.vaughan.ca/about-city-vaughan/departments/building-standards/building-permit-reports
// Each permit: a table row (number, issued, type of building, type of work, value, units, area, block),
// then Owner (name + mailing address), Project Address / Unit / Legal, and Project Description lines.
// Reports are published ~10 days after month end, so we read the latest two reports every run;
// unchanged permits are skipped by the merge. No coordinates → geocoded (cached).
import type { CityAdapter, RawParty, RawPermit } from "../types";
import { isoDaysAgo, num } from "./_shared";
import { isSignPermit } from "./_arcgis";
import { fetchPdfItems, fetchText, loadPdfFixture, MONTHS, sameLine, type PdfItem } from "../pdf/extract";
import { looksLikeCompany } from "../enrich/link";

const BASE = "https://www.vaughan.ca";
const INDEX = `${BASE}/about-city-vaughan/departments/building-standards/building-permit-reports`;
const PERMIT_RE = /^\d{2} \d{6} \d{3} \d{2}-[A-Z]+$/;
const HEADER_RE = /^(The City of Vaughan|2141 Major Mackenzie Drive|Vaughan, Ontario|Canada, L6A 1T1|Tel \(905\).*|Fax \(905\).*|Monthly Building Permit Issuance Report|Building Standards Department|Based on Building permits Issued between|and|Date Printed:|Page \d+ of \d+|Permit Number|Issued|Type of Building|Type of Work|Estimated Value|Units Created|Area|City Block|Owner:|Project Address\/Legal Description:|Unit:|Project Description:|Print Flag:)$/;
const POSTAL = /\s*[A-Z]\d[A-Z]\s?\d[A-Z]\d\s*$/i;

export interface VaughanRecord {
  permit_number: string; issued: string | null; building_type: string; work_type: string;
  value: number | null; units: number | null; area_sqm: number | null;
  owner: string | null; address: string; postal_code: string | null; unit: string | null; legal: string; description: string;
}

const join = (xs: PdfItem[]) => xs.map((i) => i.str).join(" ").replace(/\s+/g, " ").trim();

function mdy(s: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s.trim());
  return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : null;
}

export function parseVaughanItems(items: PdfItem[]): VaughanRecord[] {
  const anchors = items.map((it, idx) => (it.x < 60 && PERMIT_RE.test(it.str) ? idx : -1)).filter((i) => i >= 0);
  return anchors.map((start, n) => {
    const a = items[start];
    const block = items.slice(start, n + 1 < anchors.length ? anchors[n + 1] : items.length);
    const row = sameLine(block, a, 2);
    const col = (lo: number, hi: number) => join(row.filter((i) => i.x >= lo && i.x < hi));
    const labelLine = (label: string) => block.find((i) => i.str === label);
    const ownerL = labelLine("Owner:");
    const addrL = labelLine("Project Address/Legal Description:");
    const descL = labelLine("Project Description:");
    const owner = ownerL ? join(sameLine(block, ownerL, 2, 190, 9999)) : "";
    const ownerName = owner.split(/\s*,\s*/)[0].replace(/\s*c\/o\b.*$/i, "").trim();
    const addrItems = addrL ? sameLine(block, addrL, 2, 190, 9999) : [];
    const rawAddr = join(addrItems.filter((i) => i.x < 400));
    const postal = POSTAL.exec(rawAddr)?.[0].trim().toUpperCase() ?? null;
    // Description: the Project Description line and any wrapped lines after it, minus page furniture and the Y/N print flag
    const descStart = descL ? block.indexOf(descL) : block.length;
    const desc = block.slice(descStart).filter((i) => i !== descL && i.x >= 150 && i.x < 660 && !HEADER_RE.test(i.str) && !/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(i.str));
    return {
      permit_number: a.str,
      issued: mdy(col(100, 175)),
      building_type: col(175, 305),
      work_type: col(305, 440),
      value: num(col(440, 570)),
      units: num(col(570, 620)),
      area_sqm: num(col(620, 670)),
      owner: ownerName || null,
      address: rawAddr.replace(POSTAL, "").trim(),
      postal_code: postal ? postal.replace(/^(\w{3})\s?(\w{3})$/, "$1 $2") : null,
      unit: join(addrItems.filter((i) => i.x >= 400 && i.x < 460 && i.str !== "Unit:")) || null,
      legal: join(addrItems.filter((i) => i.x >= 460)),
      description: join(desc),
    };
  });
}

function category(r: VaughanRecord): RawPermit["category"] {
  const suffix = r.permit_number.split("-").pop();
  const t = `${r.work_type} ${r.building_type}`.toLowerCase();
  if (/demoli/.test(t)) return "demolition";
  if (suffix === "PL" || /plumbing|backflow|site service/.test(t)) return "plumbing";
  if (/hvac|mechanical|fire protection/.test(t)) return "mechanical";
  return null;
}

export function mapVaughan(r: VaughanRecord, sourceUrl: string | null): RawPermit {
  const parties: RawParty[] = [];
  if (r.owner && looksLikeCompany(r.owner)) parties.push({ name: r.owner, role: "owner" });
  return {
    source: "vaughan",
    permit_number: r.permit_number,
    city: "Vaughan",
    raw_address: r.address,
    postal_code: r.postal_code,
    lat: null, lng: null,
    category: category(r),
    status: "issued",
    work_type_hint: r.work_type || null,
    building_type_hint: r.building_type || null,
    description: r.description || null,
    declared_value_cad: r.value && r.value > 0 ? r.value : null,
    dwelling_units: r.units && r.units > 0 ? r.units : null,
    floor_area_sqm: r.area_sqm && r.area_sqm > 0 ? r.area_sqm : null,
    issued_date: r.issued,
    source_url: sourceUrl,
    parties,
    raw: r,
  };
}

/** Accordion links: <a href="/media/353231/download?inline">November 2026</a> */
export function parseVaughanIndex(html: string): { url: string; month: string }[] {
  const out = new Map<string, string>();
  const re = /href="((?:https?:\/\/(?:www\.)?vaughan\.ca)?\/media\/\d+\/download[^"]*)"[^>]*>\s*(?:<[^>]+>\s*)*([A-Za-z]+)\s+(\d{4})\s*</g;
  for (const m of html.matchAll(re)) {
    const mo = MONTHS.indexOf(m[2].toLowerCase());
    if (mo < 0) continue;
    const href = m[1].replace(/&amp;/g, "&");
    out.set(href.startsWith("http") ? href : `${BASE}${href}`, `${m[3]}-${String(mo + 1).padStart(2, "0")}`);
  }
  return [...out].map(([url, month]) => ({ url, month })).sort((a, b) => b.month.localeCompare(a.month));
}

/** "2026-11=https://… 2026-10=https://…" → newest first */
export function parseReportList(v: string): { url: string; month: string }[] {
  return v.split(/[\s,]+/).map((p) => /^(\d{4}-\d{2})=(https:\/\/\S+)$/.exec(p)).filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ month: m[1], url: m[2] })).sort((a, b) => b.month.localeCompare(a.month));
}

export const vaughan: CityAdapter = {
  id: "vaughan",
  city: "Vaughan",
  async fetch({ mode, sinceDays, limit }) {
    const keep = (r: VaughanRecord) => !isSignPermit(r.work_type, r.building_type, r.description.slice(0, 60));
    if (mode === "mock") return parseVaughanItems(loadPdfFixture("vaughan")).filter(keep).map((r) => mapVaughan(r, null));
    // vaughan.ca refuses automated requests to the index page (403), though the PDFs download fine.
    // VAUGHAN_REPORT_URLS ("2026-11=https://…/media/353231/download 2026-10=…") is read first; the index is a fallback.
    let reports = parseReportList(process.env.VAUGHAN_REPORT_URLS ?? "");
    if (!reports.length) reports = parseVaughanIndex(await fetchText(INDEX));
    if (!reports.length) throw new Error("no Vaughan reports: set VAUGHAN_REPORT_URLS or check the index page");
    // Latest two monthly reports, plus any older ones still inside the lookback window
    const sinceMonth = isoDaysAgo(sinceDays).slice(0, 7);
    const pick = reports.filter((r, i) => i < 2 || r.month >= sinceMonth);
    const out: RawPermit[] = [];
    for (const rep of pick) {
      try {
        const records = parseVaughanItems(await fetchPdfItems(rep.url, 120_000));
        if (!records.length) console.warn(`[vaughan] ${rep.month}: 0 permits parsed`);
        out.push(...records.filter(keep).map((r) => mapVaughan(r, rep.url)));
      } catch (e) {
        console.warn(`[vaughan] ${rep.month} ${rep.url}: ${(e as Error).message}`);
      }
    }
    // Newest issue dates first so the per-city limit keeps the freshest permits
    return out.sort((a, b) => (b.issued_date ?? "").localeCompare(a.issued_date ?? "")).slice(0, limit);
  },
};
