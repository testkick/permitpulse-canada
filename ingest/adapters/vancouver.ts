// City of Vancouver — "Issued building permits" (Opendatasoft Explore API v2.1)
// https://opendata.vancouver.ca/explore/dataset/issued-building-permits/
import type { CityAdapter, RawParty, RawPermit } from "../types";
import { getJSON, isoDaysAgo, loadFixture, num, toDate } from "./_shared";

const BASE = "https://opendata.vancouver.ca/api/explore/v2.1/catalog/datasets/issued-building-permits/records";

function typeOfWork(t: string) {
  const s = (t ?? "").toLowerCase();
  if (s.includes("demolition")) return "demolition" as const;
  return null;
}

export function mapVancouver(r: any): RawPermit {
  const parties: RawParty[] = [];
  if (r.buildingcontractor) parties.push({ name: r.buildingcontractor, role: "general_contractor" });
  if (r.applicant && r.applicant !== r.buildingcontractor) parties.push({ name: r.applicant, role: r.applicantrole ?? undefined });
  const coords = r.geom?.geometry?.coordinates;
  const pt = r.geo_point_2d ?? (coords ? { lon: coords[0], lat: coords[1] } : null);
  return {
    source: "vancouver",
    permit_number: String(r.permitnumber),
    city: "Vancouver",
    raw_address: String(r.address ?? ""),
    lat: pt?.lat ?? null, lng: pt?.lon ?? null,
    category: typeOfWork(r.typeofwork),
    status: "issued", // this dataset only contains issued permits
    work_type_hint: r.typeofwork ?? null,
    building_type_hint: [r.specificusecategory, r.propertyuse].flat().filter(Boolean).join(", ") || null,
    description: r.projectdescription ?? null,
    declared_value_cad: num(r.projectvalue),
    dwelling_units: num(r.dwellingunits) ?? null,
    applied_date: toDate(r.permitnumbercreateddate),
    issued_date: toDate(r.issuedate),
    source_url: `https://opendata.vancouver.ca/explore/dataset/issued-building-permits/table/?q=${encodeURIComponent(r.permitnumber)}`,
    parties: parties.filter((p) => p.role || /\b(inc|ltd|corp|construction|homes|architect)/i.test(p.name)),
    raw: r,
  };
}

export const vancouver: CityAdapter = {
  id: "vancouver",
  city: "Vancouver",
  async fetch({ mode, sinceDays, limit }) {
    if (mode === "mock") return loadFixture("vancouver").map(mapVancouver);
    const out: any[] = [];
    for (let offset = 0; offset < limit; offset += 100) {
      const url = `${BASE}?where=${encodeURIComponent(`issuedate >= date'${isoDaysAgo(sinceDays)}'`)}&order_by=issuedate%20desc&limit=${Math.min(100, limit - offset)}&offset=${offset}`;
      const j = await getJSON<{ results: any[] }>(url);
      out.push(...j.results);
      if (j.results.length < 100) break;
    }
    return out.map(mapVancouver);
  },
};
