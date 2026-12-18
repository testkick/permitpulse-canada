// City of Mississauga planning applications (ArcGIS Online; each layer holds active ones and those approved since 2016)
//  - Site Plan Applications: active only
//  - Rezoning Applications (OZ, OPA, OZ/OPA, H-OZ): active, plus approved in the last two years —
//    an approved rezoning is usually still ahead of site plan and building permit
// Same schema on both: applicant, description, residential units by type and non-residential GFA.
import type { CityAdapter, RawParty, RawPermit } from "../types";
import { loadFixture, num } from "./_shared";
import { arcgisQuery, epochToDate, featurePoint } from "./_arcgis";
import { AGENT } from "./_planning";
import { looksLikeCompany } from "../enrich/link";

const BASE = "https://services6.arcgis.com/hM5ymMLbxIyWTjn2/ArcGIS/rest/services";
const SITE_PLANS = `${BASE}/Site_Plan_Applications/FeatureServer/0`;
const REZONINGS = `${BASE}/Rezoning_Applications/FeatureServer/0`;
const REZONING_APPROVED_DAYS = 730;

export function mapMississaugaSp(f: { attributes: any; geometry?: any }, source = "mississauga_sp"): RawPermit {
  const a = f.attributes;
  const { lat, lng } = featurePoint(f.geometry);
  const applicant = String(a.APPLICANT ?? "").trim();
  const parties: RawParty[] = applicant && looksLikeCompany(applicant) && !AGENT.test(applicant) ? [{ name: applicant, role: "developer" }] : [];
  const units = num(a.TOTAL_RES_UNITS);
  const gfa = num(a.TOTAL_NON_RES_GFA);
  return {
    source,
    permit_number: String(a.APP_FILE_NO).trim(),
    city: "Mississauga",
    raw_address: String(a.SITE_ADDRESS ?? a.GENERAL_LOCATION ?? "").split(/\s*[;&]\s*/)[0],
    lat, lng,
    category: "planning",
    status: "in_review", // approved rezonings are still pre-permit
    work_type_hint: `${titleCase(a.TYPE_DESC ?? "Site plan")} application`,
    building_type_hint: a.CATEGORY_DESC ?? null,
    description: [`${titleCase(a.TYPE_DESC ?? "Site plan")} application${a.SIMPLE_STATUS === "Approved" ? " (approved)" : ""}`, a.DESCRIPTION].filter(Boolean).join(": "),
    dwelling_units: units && units > 0 ? units : null,
    floor_area_sqm: gfa && gfa > 0 ? gfa : null,
    applied_date: epochToDate(a.APPLICATION_DATE),
    source_url: "https://www.mississauga.ca/services-and-programs/building-and-renovating/development-applications/",
    parties,
    raw: a,
  };
}

const titleCase = (s: string) => /[a-z]/.test(s) ? s : s.toLowerCase().replace(/(^|[\s/('])([a-z])/g, (_m, p, c) => p + c.toUpperCase()).replace(/\bOpa\b/, "OPA");

export const mississaugaSp: CityAdapter = {
  id: "mississauga_sp",
  city: "Mississauga",
  async fetch({ mode, limit }) {
    if (mode === "mock") return loadFixture("mississauga_sp").map((a) => mapMississaugaSp({ attributes: a, geometry: a.__geometry }));
    const feats = await arcgisQuery(SITE_PLANS, { where: "SIMPLE_STATUS = 'Active'", orderBy: "APPLICATION_DATE DESC", limit, pageSize: 2000 });
    return feats.filter(hasAddress).map((f) => mapMississaugaSp(f));
  },
};

const hasAddress = (f: { attributes: any }) => f.attributes.APP_FILE_NO && f.attributes.SITE_ADDRESS;

export const mississaugaOz: CityAdapter = {
  id: "mississauga_oz",
  city: "Mississauga",
  async fetch({ mode, limit }) {
    if (mode === "mock") return loadFixture("mississauga_oz").map((a) => mapMississaugaSp({ attributes: a, geometry: a.__geometry }, "mississauga_oz"));
    const since = new Date(Date.now() - REZONING_APPROVED_DAYS * 86_400_000).toISOString().slice(0, 10);
    const feats = await arcgisQuery(REZONINGS, {
      where: `SIMPLE_STATUS = 'Active' OR APPROVAL_DATE >= DATE '${since}'`,
      orderBy: "APPLICATION_DATE DESC", limit, pageSize: 2000,
    });
    return feats.filter(hasAddress).map((f) => mapMississaugaSp(f, "mississauga_oz"));
  },
};
