// City of Calgary — "Building Permits" (Socrata c2es-76ed)
// https://data.calgary.ca/Business-and-Economic-Activity/Building-Permits/c2es-76ed
import type { CityAdapter, RawParty, RawPermit } from "../types";
import { getJSON, isoDaysAgo, loadFixture, mapStatus, num, socrataHeaders, SQFT_TO_SQM, toDate } from "./_shared";

const URL_ = "https://data.calgary.ca/resource/c2es-76ed.json";

export function mapCalgary(r: any): RawPermit {
  const parties: RawParty[] = [];
  if (r.contractorname) parties.push({ name: r.contractorname, role: "general_contractor" });
  if (r.applicantname && r.applicantname !== r.contractorname) parties.push({ name: r.applicantname });
  const sqft = num(r.totalsqft);
  const wc = String(r.workclassgroup ?? r.workclass ?? "").toLowerCase();
  return {
    source: "calgary",
    permit_number: String(r.permitnum),
    city: "Calgary",
    raw_address: String(r.originaladdress ?? ""),
    lat: num(r.latitude), lng: num(r.longitude),
    category: wc.includes("demolition") ? "demolition" : null,
    status: mapStatus(r.statuscurrent),
    work_type_hint: [r.workclassgroup, r.workclass, r.permittype].filter(Boolean).join(" / "),
    building_type_hint: [r.permitclassmapped, r.permitclass].filter(Boolean).join(" / "),
    description: r.description ?? null,
    declared_value_cad: num(r.estprojectcost),
    dwelling_units: num(r.housingunits),
    floor_area_sqm: sqft ? Math.round(sqft * SQFT_TO_SQM) : null,
    applied_date: toDate(r.applieddate),
    issued_date: toDate(r.issueddate),
    source_url: `https://data.calgary.ca/resource/c2es-76ed.json?permitnum=${encodeURIComponent(r.permitnum)}`,
    parties: parties.filter((p) => p.role || /\b(inc|ltd|corp|construction|homes|architect)/i.test(p.name)),
    raw: r,
  };
}

export const calgary: CityAdapter = {
  id: "calgary",
  city: "Calgary",
  async fetch({ mode, sinceDays, limit }) {
    if (mode === "mock") return loadFixture("calgary").map(mapCalgary);
    const since = isoDaysAgo(sinceDays);
    const where = `applieddate >= '${since}' OR issueddate >= '${since}' OR completeddate >= '${since}'`;
    const url = `${URL_}?$where=${encodeURIComponent(where)}&$order=${encodeURIComponent("applieddate DESC")}&$limit=${limit}`;
    return (await getJSON<any[]>(url, { headers: socrataHeaders() })).map(mapCalgary);
  },
};
