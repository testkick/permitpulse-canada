// City of Toronto — "Building Permits - Active Permits" (CKAN datastore)
// https://open.toronto.ca/dataset/building-permits-active-permits/
// No coordinates in this feed → the normalizer geocodes (cached).
import type { CityAdapter, RawParty, RawPermit } from "../types";
import { getJSON, isoDaysAgo, loadFixture, mapStatus, num, toDate } from "./_shared";

const CKAN = "https://ckan0.cf.opendata.inter.prod-toronto.ca/api/3/action";
const PACKAGE = "building-permits-active-permits";

function category(permitType: string): RawPermit["category"] {
  const s = (permitType ?? "").toLowerCase();
  if (s.includes("demolition")) return "demolition";
  if (s.includes("plumbing") || s.includes("drain")) return "plumbing";
  if (s.includes("mechanical") || s.includes("hvac") || s.includes("fire/security")) return "mechanical";
  if (s.includes("electric")) return "electrical";
  return null;
}

function revisionedNumber(r: any) {
  const num = String(r.PERMIT_NUM).trim();
  const rev = String(r.REVISION_NUM ?? "").trim();
  return rev && !/^0+$/.test(rev) ? `${num} rev ${rev}` : num;
}

export function mapToronto(r: any): RawPermit {
  const street = [r.STREET_NUM, r.STREET_NAME, r.STREET_TYPE, r.STREET_DIRECTION].filter(Boolean).join(" ");
  const parties: RawParty[] = [];
  if (r.BUILDER_NAME) parties.push({ name: r.BUILDER_NAME, role: "general_contractor" });
  return {
    source: "toronto",
    // Toronto's key is PERMIT_NUM + REVISION_NUM; revisions share a permit number
    permit_number: revisionedNumber(r),
    city: "Toronto",
    raw_address: street,
    postal_code: r.POSTAL ?? null,
    lat: num(r.LATITUDE), lng: num(r.LONGITUDE), // absent in the live feed; present in fixtures
    category: category(r.PERMIT_TYPE),
    status: mapStatus(r.STATUS),
    work_type_hint: [r.PERMIT_TYPE, r.WORK].filter(Boolean).join(" / "),
    building_type_hint: [r.STRUCTURE_TYPE, r.PROPOSED_USE].filter(Boolean).join(" / "),
    description: r.DESCRIPTION ?? null,
    declared_value_cad: num(r.EST_CONST_COST),
    dwelling_units: num(r.DWELLING_UNITS_CREATED),
    applied_date: toDate(r.APPLICATION_DATE),
    issued_date: toDate(r.ISSUED_DATE),
    source_url: `https://open.toronto.ca/dataset/${PACKAGE}/`,
    parties,
    raw: r,
  };
}

export const toronto: CityAdapter = {
  id: "toronto",
  city: "Toronto",
  async fetch({ mode, sinceDays, limit }) {
    if (mode === "mock") return loadFixture("toronto").map(mapToronto);
    const pkg = await getJSON<any>(`${CKAN}/package_show?id=${PACKAGE}`);
    const res = pkg.result.resources.find((x: any) => x.datastore_active);
    if (!res) throw new Error("no datastore resource for Toronto active permits");
    const since = isoDaysAgo(sinceDays);
    const out: any[] = [];
    for (let offset = 0; offset < limit; offset += 500) {
      const url = `${CKAN}/datastore_search?resource_id=${res.id}&sort=${encodeURIComponent("APPLICATION_DATE desc")}&limit=${Math.min(500, limit - offset)}&offset=${offset}`;
      const j = await getJSON<any>(url);
      const recs = j.result.records as any[];
      out.push(...recs);
      const oldest = recs.at(-1)?.APPLICATION_DATE;
      if (recs.length < 500 || (oldest && toDate(oldest)! < since)) break;
    }
    return out.filter((r) => (toDate(r.ISSUED_DATE) ?? toDate(r.APPLICATION_DATE) ?? "") >= since).map(mapToronto);
  },
};
