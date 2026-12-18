// City of Edmonton — Development Permits (Socrata 2ccn-pwtu), major development permits only.
// Major DPs cover multi-unit housing, commercial, industrial and institutional work; minor DPs are mostly
// single houses that reach us anyway through building permits. Applicant names are not published.
import type { CityAdapter, RawPermit } from "../types";
import { getJSON, isoDaysAgo, loadFixture, num, socrataHeaders, toDate } from "./_shared";
import { planningLookback } from "./_planning";

const URL_ = "https://data.edmonton.ca/resource/2ccn-pwtu.json";

export function mapEdmontonDp(r: any): RawPermit {
  const approved = /approved/i.test(r.status ?? "");
  return {
    source: "edmonton_dp",
    permit_number: String(r.city_file_number),
    city: "Edmonton",
    raw_address: String(r.address ?? ""),
    lat: num(r.latitude), lng: num(r.longitude),
    category: "planning",
    status: "in_review", // an approved DP is still pre-construction: the building permit comes next
    work_type_hint: `${r.permit_type ?? "Development permit"}${r.permit_class ? ` (${r.permit_class})` : ""}`,
    building_type_hint: r.zoning ? `Zoning ${r.zoning}` : null,
    description: [`Development permit ${approved ? "approved" : String(r.status ?? "").toLowerCase()}`, r.description_of_development].filter(Boolean).join(": "),
    applied_date: toDate(r.permit_date),
    source_url: `https://data.edmonton.ca/resource/2ccn-pwtu.json?city_file_number=${encodeURIComponent(r.city_file_number)}`,
    parties: [],
    raw: r,
  };
}

export const edmontonDp: CityAdapter = {
  id: "edmonton_dp",
  city: "Edmonton",
  async fetch({ mode, sinceDays, limit }) {
    if (mode === "mock") return loadFixture("edmonton_dp").map(mapEdmontonDp);
    const where = `permit_type = 'Major Development Permit' AND status in ('Approved','In Progress') AND permit_date >= '${isoDaysAgo(planningLookback(sinceDays))}'`;
    const url = `${URL_}?$where=${encodeURIComponent(where)}&$order=${encodeURIComponent("permit_date DESC")}&$limit=${limit}`;
    const rows = await getJSON<any[]>(url, { headers: socrataHeaders() });
    return rows.filter((r) => r.address && r.city_file_number).map(mapEdmontonDp);
  },
};
