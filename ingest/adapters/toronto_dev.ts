// City of Toronto — "Development Applications" (CKAN datastore, refreshed daily)
// https://open.toronto.ca/dataset/development-applications/
// Community Planning applications: OZ (official plan / rezoning), SA (site plan), SB (subdivision), CD (condo), PL (part lot).
// The contact fields are the City planner, not the applicant, so no stakeholders come from this source.
import type { CityAdapter, RawPermit } from "../types";
import { getJSON, isoDaysAgo, loadFixture, toDate } from "./_shared";
import { DEAD_STATUS, mtmToLatLng, planningLookback } from "./_planning";

const CKAN = "https://ckan0.cf.opendata.inter.prod-toronto.ca/api/3/action";
const RESOURCE = "8907d8ed-c515-4ce9-b674-9f8c6eefcf0d";
const TYPE: Record<string, string> = {
  OZ: "Official Plan / Rezoning", SA: "Site Plan", SB: "Plan of Subdivision", CD: "Condominium", PL: "Part Lot Control",
};

function status(s: string): RawPermit["status"] {
  if (/received|submitted|incomplete/i.test(s)) return "applied";
  return "in_review"; // under review, approved, council decision, appeal…
}

export function mapTorontoDev(r: any): RawPermit {
  const type = TYPE[String(r.APPLICATION_TYPE ?? "").trim()] ?? String(r.APPLICATION_TYPE ?? "").trim();
  const street = [r.STREET_NUM, r.STREET_NAME, r.STREET_TYPE, r.STREET_DIRECTION].map((s) => String(s ?? "").trim()).filter(Boolean).join(" ");
  const ll = mtmToLatLng(Number(r.X), Number(r.Y));
  const postal = String(r.POSTAL ?? "").trim();
  return {
    source: "toronto_dev",
    permit_number: String(r["APPLICATION#"]).trim(),
    city: "Toronto",
    raw_address: street,
    postal_code: /^[A-Z]\d[A-Z]\s?\d[A-Z]\d$/i.test(postal) ? postal : null,
    lat: ll?.lat ?? null, lng: ll?.lng ?? null,
    category: "planning",
    status: status(String(r.STATUS ?? "")),
    work_type_hint: `${type} application`,
    description: [`${type} application (${String(r.STATUS ?? "").trim()})`, r.DESCRIPTION].filter(Boolean).join(": "),
    applied_date: toDate(r.DATE_SUBMITTED),
    source_url: r.APPLICATION_URL || "https://open.toronto.ca/dataset/development-applications/",
    parties: [],
    raw: r,
  };
}

export const torontoDev: CityAdapter = {
  id: "toronto_dev",
  city: "Toronto",
  async fetch({ mode, sinceDays, limit }) {
    if (mode === "mock") return loadFixture("toronto_dev").map(mapTorontoDev);
    const since = isoDaysAgo(planningLookback(sinceDays));
    const out: any[] = [];
    for (let offset = 0; offset < limit * 3; offset += 500) {
      const url = `${CKAN}/datastore_search?resource_id=${RESOURCE}&sort=${encodeURIComponent("DATE_SUBMITTED desc")}&limit=500&offset=${offset}`;
      const recs = (await getJSON<any>(url)).result.records as any[];
      out.push(...recs);
      const oldest = recs.at(-1)?.DATE_SUBMITTED;
      if (recs.length < 500 || (oldest && (toDate(oldest) ?? "") < since)) break;
    }
    // One application can be listed once per address; keep its first (lowest _id) address so reruns are stable
    const byNumber = new Map<string, any>();
    for (const r of out.sort((a, b) => Number(a._id) - Number(b._id))) {
      const k = String(r["APPLICATION#"] ?? "").trim();
      if (k && !byNumber.has(k)) byNumber.set(k, r);
    }
    return [...byNumber.values()]
      .filter((r) => (toDate(r.DATE_SUBMITTED) ?? "") >= since && !DEAD_STATUS.test(String(r.STATUS ?? "")) && r.STREET_NUM && r.STREET_NAME)
      .sort((a, b) => String(b.DATE_SUBMITTED).localeCompare(String(a.DATE_SUBMITTED)))
      .slice(0, limit)
      .map(mapTorontoDev);
  },
};
