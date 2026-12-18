// City of Mississauga — "Issued Building Permits" (ArcGIS FeatureServer, permits issued since 2018)
// https://services6.arcgis.com/hM5ymMLbxIyWTjn2/ArcGIS/rest/services/Issued_Building_Permits/FeatureServer/0
// Has lat/lng, value, scope, building type, units, area. No contractor or owner names.
// The layer is refreshed in batches (not daily), so we always look back at least 45 days; unchanged rows are skipped by the merge.
import type { CityAdapter, RawPermit } from "../types";
import { isoDaysAgo, loadFixture, mapStatus, num } from "./_shared";
import { arcDate, arcgisQuery, epochToDate } from "./_arcgis";

const LAYER = "https://services6.arcgis.com/hM5ymMLbxIyWTjn2/ArcGIS/rest/services/Issued_Building_Permits/FeatureServer/0";
const MIN_LOOKBACK = 45;

function category(a: any): RawPermit["category"] {
  const s = `${a.BP_NO ?? ""} ${a.SCOPE ?? ""} ${a.APP_DETAIL ?? ""}`.toUpperCase();
  if (a.DEMO === "Y" || /DEMOLI/.test(s)) return "demolition";
  if (/^DRAIN|PLUMB/.test(s)) return "plumbing";
  if (/HVAC|MECHANICAL/.test(s)) return "mechanical";
  if (/ELECTRIC/.test(s)) return "electrical";
  return null;
}

export function mapMississauga(a: any): RawPermit {
  const complete = epochToDate(a.COMPLETE_DATE);
  return {
    source: "mississauga",
    permit_number: String(a.BP_NO).trim(),
    city: "Mississauga",
    raw_address: String(a.ADDRESS ?? ""),
    postal_code: a.POSTAL_CODE ?? null,
    lat: num(a.LATITUDE), lng: num(a.LONGITUDE),
    category: category(a),
    status: complete ? "completed" : mapStatus(a.STATUS) ?? "issued",
    work_type_hint: [a.SCOPE, a.APP_DETAIL].filter(Boolean).join(" / "),
    building_type_hint: [a.FILE_TYPE, a.BLDG_TYPE].filter(Boolean).join(" / "),
    description: a.DESCRIPTION ?? null,
    declared_value_cad: num(a.EST_CON_VALUE),
    dwelling_units: num(a.RES_UNITS),
    floor_area_sqm: num(a.APPL_AREA),
    storeys: num(a.STOREYS),
    applied_date: epochToDate(a.APPLICATION_DATE),
    issued_date: epochToDate(a.ISSUE_DATE),
    source_url: `${LAYER}/query?where=${encodeURIComponent(`BP_NO='${String(a.BP_NO).replace(/'/g, "''")}'`)}&outFields=*&f=html`,
    parties: [],
    raw: a,
  };
}

export const mississauga: CityAdapter = {
  id: "mississauga",
  city: "Mississauga",
  async fetch({ mode, sinceDays, limit }) {
    if (mode === "mock") return loadFixture("mississauga").map(mapMississauga);
    const since = isoDaysAgo(Math.max(sinceDays, MIN_LOOKBACK));
    const feats = await arcgisQuery(LAYER, {
      where: `ISSUE_DATE >= ${arcDate(since)} OR COMPLETE_DATE >= ${arcDate(since)}`,
      orderBy: "ISSUE_DATE DESC",
      limit, pageSize: 2000, returnGeometry: false,
    });
    return feats.map((f) => mapMississauga(f.attributes));
  },
};
