// City of Edmonton — "General Building Permits" (Socrata 24uj-dj8v)
// https://data.edmonton.ca/Urban-Planning-Economy/General-Building-Permits/24uj-dj8v
// Note: Edmonton publishes this dataset without applicant/contractor names.
import type { CityAdapter, RawPermit } from "../types";
import { getJSON, isoDaysAgo, loadFixture, num, socrataHeaders, SQFT_TO_SQM, toDate } from "./_shared";

const URL_ = "https://data.edmonton.ca/resource/24uj-dj8v.json";

export function mapEdmonton(r: any): RawPermit {
  const wt = String(r.work_type ?? "").toLowerCase();
  const area = num(r.floor_area);
  return {
    source: "edmonton",
    permit_number: String(r.permit_number ?? r.row_id),
    city: "Edmonton",
    raw_address: String(r.address ?? ""),
    lat: num(r.latitude), lng: num(r.longitude),
    category: wt.includes("demolition") ? "demolition" : null,
    status: "issued",
    work_type_hint: [r.work_type, r.job_category].filter(Boolean).join(" / "),
    building_type_hint: r.building_type ?? null,
    description: r.job_description ?? null,
    declared_value_cad: num(r.construction_value),
    dwelling_units: num(r.units_added),
    // Edmonton reports floor area in square feet. Verify against the live data dictionary before relying on it.
    floor_area_sqm: area ? Math.round(area * SQFT_TO_SQM) : null,
    applied_date: toDate(r.permit_date),
    issued_date: toDate(r.issue_date),
    source_url: `https://data.edmonton.ca/resource/24uj-dj8v.json?row_id=${encodeURIComponent(r.row_id ?? "")}`,
    parties: [],
    raw: r,
  };
}

export const edmonton: CityAdapter = {
  id: "edmonton",
  city: "Edmonton",
  async fetch({ mode, sinceDays, limit }) {
    if (mode === "mock") return loadFixture("edmonton").map(mapEdmonton);
    const url = `${URL_}?$where=${encodeURIComponent(`issue_date >= '${isoDaysAgo(sinceDays)}'`)}&$order=${encodeURIComponent("issue_date DESC")}&$limit=${limit}`;
    return (await getJSON<any[]>(url, { headers: socrataHeaders() })).map(mapEdmonton);
  },
};
