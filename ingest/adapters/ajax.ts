// Town of Ajax — planning applications (AMANDA, published as an ArcGIS Server feature layer behind the town's dashboard)
// https://ajaxmaps.ajax.ca/gisernie/rest/services/Planning/AmandaPAs_Public/FeatureServer/0
// Site plans, site plan amendments, rezonings, OPAs, plans of subdivision and condominium, with units by
// type, condo/rental split and non-residential GFA. Open applications, plus ones approved in the last two years.
// Minor variances, land divisions and part-lot control are skipped (mostly single-lot residential).
// Ajax publishes no building permits as open data.
import type { CityAdapter, RawParty, RawPermit } from "../types";
import { loadFixture, num } from "./_shared";
import { arcgisQuery, epochToDate, featurePoint } from "./_arcgis";
import { AGENT } from "./_planning";
import { looksLikeCompany } from "../enrich/link";

const LAYER = "https://ajaxmaps.ajax.ca/gisernie/rest/services/Planning/AmandaPAs_Public/FeatureServer/0";
const APPROVED_DAYS = 730;
const SKIP_TYPES = ["MV", "LD", "PLC"];

export function mapAjax(f: { attributes: any; geometry?: any }): RawPermit {
  const a = f.attributes;
  const { lat, lng } = featurePoint(f.geometry);
  // FOLDERNAME is the owner/applicant ("2145499 Ontario Inc.") or just the address
  const name = String(a.FOLDERNAME ?? "").trim();
  const isAddress = /^\d+\s/.test(name) && !/\b(inc|ltd|limited|corp|corporation|co)\b\.?/i.test(name);
  const parties: RawParty[] = name && !isAddress && looksLikeCompany(name) && !AGENT.test(name) ? [{ name, role: "developer" }] : [];
  const approved = a.STATUS_OC === "Approved";
  const units = num(a.TOTAL_RESIDENTIAL_UNITS);
  const gfa = num(a.NON_RESIDENTIAL_GFA);
  const type = String(a.FOLDERTYPEDESC ?? "Planning");
  return {
    source: "ajax",
    permit_number: String(a.REFERENCEFILE || `AJ-${a.FOLDERRSN}`).trim(),
    city: "Ajax",
    raw_address: String(a.FULL_ADDRESS ?? "").replace(/\s+/g, " ").trim(),
    lat, lng,
    category: "planning",
    status: /^application$/i.test(String(a.STATUSDESC ?? "")) ? "applied" : "in_review",
    work_type_hint: `${type} application${a.WORKDESC ? ` (${a.WORKDESC})` : ""}`,
    building_type_hint: [a.SUBDESC, a.PROPOSEDLANDUSE].filter(Boolean).join(" / ") || null,
    description: [`${type} application${approved ? " (approved)" : ""}`, a.FOLDERDESCRIPTION].filter(Boolean).join(": "),
    dwelling_units: units && units > 0 ? units : null,
    floor_area_sqm: gfa && gfa > 0 ? gfa : null,
    applied_date: epochToDate(a.INDATE),
    source_url: "https://townofajax.maps.arcgis.com/apps/dashboards/9c5b713c67214a48a2b527505abc8fbe",
    parties,
    raw: a,
  };
}

export const ajax: CityAdapter = {
  id: "ajax",
  city: "Ajax",
  async fetch({ mode, limit }) {
    if (mode === "mock") return loadFixture("ajax").map((a) => mapAjax({ attributes: a, geometry: a.__geometry }));
    const since = new Date(Date.now() - APPROVED_DAYS * 86_400_000).toISOString().slice(0, 10);
    const feats = await arcgisQuery(LAYER, {
      where: `FOLDERTYPE NOT IN (${SKIP_TYPES.map((t) => `'${t}'`).join(",")}) AND (STATUS_OC = 'Open' OR (STATUS_OC = 'Approved' AND FINAL_APPROVAL_DATE >= DATE '${since}'))`,
      orderBy: "INDATE DESC", limit, pageSize: 1000,
    });
    return feats.filter((f) => f.attributes.FULL_ADDRESS).map(mapAjax);
  },
};
