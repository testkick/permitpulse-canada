// City of Burnaby — daily "Permits Issued On: <date>" PDF reports (no API).
// Index: https://www.burnaby.ca/services-and-payments/permits-and-applications/building-permits-issued-and-tabulation-reports
// Each permit is a labelled block: site address, legal description, permit number, category / type of change,
// value of work, units, applicant, one or more contractors (name + address), description.
// Reports appear one to two weeks after the issue date, so we always look back at least 30 days.
// No coordinates → geocoded (cached).
import type { CityAdapter, RawParty, RawPermit } from "../types";
import { isoDaysAgo, num } from "./_shared";
import { isSignPermit } from "./_arcgis";
import { fetchPdfItems, fetchText, loadPdfFixture, MONTHS, type PdfItem } from "../pdf/extract";
import { roleFromName } from "../normalize/classify";
import { looksLikeCompany } from "../enrich/link";

const INDEX = "https://www.burnaby.ca/services-and-payments/permits-and-applications/building-permits-issued-and-tabulation-reports";
const MIN_LOOKBACK = 30;
const LABELS = new Set(["Site Address", "Legal Description", "Current / Underlying Zone", "Permit", "Number", "Permit Category",
  "Type of Change", "Value of Work", "Number of Units", "Applicant Name", "Contractor Name", "Contractor Address", "Description"]);

export interface BurnabyRecord {
  site_address: string; legal: string; permit_number: string; category: string; change: string;
  value: number | null; units: number | null; applicant: string | null; contractors: string[]; description: string;
}

const join = (xs: PdfItem[]) => xs.map((i) => i.str).join(" ").replace(/\s+/g, " ").trim();

export function parseBurnabyItems(items: PdfItem[]): { date: string | null; records: BurnabyRecord[] } {
  const head = items.find((i) => /^Permits Issued On:/i.test(i.str));
  let date: string | null = null;
  const m = head && /On:\s*([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/.exec(head.str);
  if (m) {
    const mo = MONTHS.indexOf(m[1].toLowerCase());
    if (mo >= 0) date = `${m[3]}-${String(mo + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  }
  const anchors = items.map((it, idx) => (it.str === "Site Address" ? idx : -1)).filter((i) => i >= 0);
  const records: BurnabyRecord[] = [];
  anchors.forEach((start, n) => {
    const block = items.slice(start + 1, n + 1 < anchors.length ? anchors[n + 1] : items.length);
    let section: "top" | "applicant" | "contractor" | "description" = "top";
    const top: PdfItem[] = [], applicant: PdfItem[] = [], desc: PdfItem[] = [];
    const contractors: PdfItem[][] = [];
    for (const it of block) {
      if (it.str === "Applicant Name") { section = "applicant"; continue; }
      if (it.str === "Contractor Name") { section = "contractor"; contractors.push([]); continue; }
      if (it.str === "Description") { section = "description"; continue; }
      if (LABELS.has(it.str) || /^Permits Issued On:/i.test(it.str)) continue;
      if (section === "top") top.push(it);
      else if (section === "applicant") { if (it.x < 300) applicant.push(it); }
      else if (section === "contractor") { if (it.x < 300) contractors[contractors.length - 1].push(it); }
      else desc.push(it);
    }
    const col = (lo: number, hi: number) => top.filter((i) => i.x >= lo && i.x < hi);
    const permit = col(305, 400).find((i) => /^[A-Z]{2,4}\d{2}-\d{3,6}$/.test(i.str));
    if (!permit) return;
    const cat = join(col(400, 495));
    const catM = /^Building Permit\s*\(([^)]+)\)\s*(.*)$/i.exec(cat);
    const valueCol = col(495, 9999);
    const valueItem = valueCol.find((i) => i.str.startsWith("$"));
    const unitsItem = valueCol.find((i) => /^\d+$/.test(i.str));
    const app = join(applicant);
    records.push({
      site_address: join(col(0, 160)),
      legal: join(col(160, 305)),
      permit_number: permit.str,
      category: catM ? catM[1] : cat,
      change: catM ? catM[2] : "",
      value: valueItem ? num(valueItem.str) : null,
      units: unitsItem ? Number(unitsItem.str) : null,
      applicant: app && !/undisclosed/i.test(app) ? app : null,
      contractors: contractors.map(join).filter(Boolean),
      description: join(desc),
    });
  });
  return { date, records };
}

export function mapBurnaby(r: BurnabyRecord, date: string | null, sourceUrl: string | null): RawPermit {
  const parties: RawParty[] = [];
  const seen = new Set<string>();
  r.contractors.forEach((name, i) => {
    const k = name.toUpperCase();
    if (seen.has(k)) return;
    seen.add(k);
    parties.push({ name, role: roleFromName(name, "building") ?? (i === 0 ? "general_contractor" : undefined) });
  });
  if (r.applicant && !seen.has(r.applicant.toUpperCase()) && looksLikeCompany(r.applicant)) parties.push({ name: r.applicant });
  const units = r.units ?? null;
  const totalUnits = /\(total units:\s*(\d+)\)/i.exec(r.description);
  return {
    source: "burnaby",
    permit_number: r.permit_number,
    city: "Burnaby",
    raw_address: r.site_address,
    lat: null, lng: null,
    category: /demoli/i.test(`${r.change} ${r.description.slice(0, 40)}`) && !/new/i.test(r.change) ? "demolition" : null,
    status: "issued",
    work_type_hint: r.change || null,
    building_type_hint: r.category || null,
    description: r.description || null,
    // Sub-permits under a master permit carry $0 — the master permit holds the value
    declared_value_cad: r.value && r.value > 0 ? r.value : null,
    dwelling_units: totalUnits ? Number(totalUnits[1]) : units && units > 0 ? units : null,
    issued_date: date,
    source_url: sourceUrl,
    parties,
    raw: { ...r, report_date: date },
  };
}

/** Links on the index page: …/acquiadam/2026-12/December-4-2026.pdf (folder month can differ from the date). */
export function parseBurnabyIndex(html: string): { url: string; date: string }[] {
  const out = new Map<string, string>();
  const re = /href="((?:https?:\/\/(?:www\.)?burnaby\.ca)?\/sites\/default\/files\/acquiadam\/\d{4}-\d{2}\/([A-Za-z]+)-(\d{1,2})-(\d{4})\.pdf)"/gi;
  for (const m of html.matchAll(re)) {
    const mo = MONTHS.indexOf(m[2].toLowerCase());
    if (mo < 0) continue;
    const url = m[1].startsWith("http") ? m[1] : `https://www.burnaby.ca${m[1]}`;
    out.set(url, `${m[4]}-${String(mo + 1).padStart(2, "0")}-${m[3].padStart(2, "0")}`);
  }
  return [...out].map(([url, date]) => ({ url, date })).sort((a, b) => b.date.localeCompare(a.date));
}

export const burnaby: CityAdapter = {
  id: "burnaby",
  city: "Burnaby",
  async fetch({ mode, sinceDays, limit }) {
    const keep = (r: BurnabyRecord) => !isSignPermit(r.description.slice(0, 120), r.change);
    if (mode === "mock") {
      const { date, records } = parseBurnabyItems(loadPdfFixture("burnaby"));
      return records.filter(keep).map((r) => mapBurnaby(r, date, null));
    }
    const since = isoDaysAgo(Math.max(sinceDays, MIN_LOOKBACK));
    const reports = parseBurnabyIndex(await fetchText(INDEX)).filter((r) => r.date >= since);
    if (!reports.length) throw new Error("no Burnaby reports found on the index page (layout changed?)");
    const out: RawPermit[] = [];
    for (const rep of reports) {
      try {
        const { date, records } = parseBurnabyItems(await fetchPdfItems(rep.url));
        if (!records.length) console.warn(`[burnaby] ${rep.url}: 0 permits parsed`);
        for (const r of records.filter(keep)) out.push(mapBurnaby(r, date ?? rep.date, rep.url));
      } catch (e) {
        console.warn(`[burnaby] ${rep.url}: ${(e as Error).message}`);
      }
      if (out.length >= limit) break;
    }
    return out.slice(0, limit);
  },
};
