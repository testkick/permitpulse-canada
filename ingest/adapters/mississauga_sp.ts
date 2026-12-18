// City of Mississauga — Site Plan Applications (ArcGIS Online; active, or approved since 2016)
// https://services6.arcgis.com/hM5ymMLbxIyWTjn2/ArcGIS/rest/services/Site_Plan_Applications/FeatureServer/0
// Active applications only: applicant, description, residential units by type and non-residential GFA.
import type { CityAdapter, RawParty, RawPermit } from "../types";
import { loadFixture, num } from "./_shared";
import { arcgisQuery, epochToDate, featurePoint } from "./_arcgis";
import { AGENT } from "./_planning";
import { looksLikeCompany } from "../enrich/link";

const LAYER = "https://services6.arcgis.com/hM5ymMLbxIyWTjn2/ArcGIS/rest/services/Site_Plan_Applications/FeatureServer/0";

export function mapMississaugaSp(f: { attributes: any; geometry?: any }): RawPermit {
  const a = f.attributes;
  const { lat, lng } = featurePoint(f.geometry);
  const applicant = String(a.APPLICANT ?? "").trim();
  const parties: RawParty[] = applicant && looksLikeCompany(applicant) && !AGENT.test(applicant) ? [{ name: applicant, role: "developer" }] : [];
  const units = num(a.TOTAL_RES_UNITS);
  const gfa = num(a.TOTAL_NON_RES_GFA);
  return {
    source: "mississauga_sp",
    permit_number: String(a.APP_FILE_NO).trim(),
    city: "Mississauga",
    raw_address: String(a.SITE_ADDRESS ?? a.GENERAL_LOCATION ?? "").split(/\s*[;&]\s*/)[0],
    lat, lng,
    category: "planning",
    status: "in_review",
    work_type_hint: `${a.TYPE_DESC ?? "Site plan"} application`,
    building_type_hint: a.CATEGORY_DESC ?? null,
    description: [`${a.TYPE_DESC ?? "Site plan"} application`, a.DESCRIPTION].filter(Boolean).join(": "),
    dwelling_units: units && units > 0 ? units : null,
    floor_area_sqm: gfa && gfa > 0 ? gfa : null,
    applied_date: epochToDate(a.APPLICATION_DATE),
    source_url: "https://www.mississauga.ca/services-and-programs/building-and-renovating/development-applications/",
    parties,
    raw: a,
  };
}

export const mississaugaSp: CityAdapter = {
  id: "mississauga_sp",
  city: "Mississauga",
  async fetch({ mode, limit }) {
    if (mode === "mock") return loadFixture("mississauga_sp").map((a) => mapMississaugaSp({ attributes: a, geometry: a.__geometry }));
    const feats = await arcgisQuery(LAYER, { where: "SIMPLE_STATUS = 'Active'", orderBy: "APPLICATION_DATE DESC", limit, pageSize: 2000 });
    return feats.filter((f) => f.attributes.APP_FILE_NO && (f.attributes.SITE_ADDRESS || f.attributes.GENERAL_LOCATION)).map(mapMississaugaSp);
  },
};
