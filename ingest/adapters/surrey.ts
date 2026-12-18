// City of Surrey — "Issued Building Permits" (ArcGIS Online table, no geometry → geocoded)
// https://services5.arcgis.com/YRpe0VKTJytZSSIB/arcgis/rest/services/IssuedBuildingPermits/FeatureServer/0
// Has value, work/sub description, dwelling units, applicant + general-contractor organisations.
// IssuedDate is a "YYYYMMDD" string. Refreshed in batches, so we look back at least 45 days.
import type { CityAdapter, RawParty, RawPermit } from "../types";
import { isoDaysAgo, loadFixture, num } from "./_shared";
import { arcgisQuery, firstLine, isSignPermit, ymdToDate } from "./_arcgis";

const LAYER = "https://services5.arcgis.com/YRpe0VKTJytZSSIB/arcgis/rest/services/IssuedBuildingPermits/FeatureServer/0";
const MIN_LOOKBACK = 45;

function category(a: any): RawPermit["category"] {
  const s = `${a.WorkDescription ?? ""}`.toLowerCase();
  if (s.includes("demoli")) return "demolition";
  if (s.includes("plumb")) return "plumbing";
  if (s.includes("mechanical") || s.includes("hvac")) return "mechanical";
  if (s.includes("electric")) return "electrical";
  return null;
}

export function mapSurrey(a: any): RawPermit {
  const parties: RawParty[] = [];
  const gc = firstLine(a.BuildingGeneralContractorOrganization);
  const applicant = firstLine(a.ApplicantOrganization);
  if (gc) parties.push({ name: gc, role: "general_contractor" });
  if (applicant && applicant.toUpperCase() !== gc.toUpperCase()) parties.push({ name: applicant });
  return {
    source: "surrey",
    permit_number: String(a.PermitNumber).trim(),
    city: "Surrey",
    raw_address: String(a.ProjectAddress ?? ""),
    lat: null, lng: null,
    category: category(a),
    status: "issued",
    work_type_hint: a.WorkDescription ?? null,
    building_type_hint: a.SubDescription ?? null,
    description: [a.SubDescription, a.WorkDescription].filter(Boolean).join(" – ") || null,
    declared_value_cad: num(a.ValueOfConstruction),
    dwelling_units: num(a.DwellingUnits),
    issued_date: ymdToDate(a.IssuedDate),
    source_url: `${LAYER}/query?where=${encodeURIComponent(`PermitNumber='${String(a.PermitNumber).replace(/'/g, "''")}'`)}&outFields=*&f=html`,
    parties,
    raw: a,
  };
}

export const surrey: CityAdapter = {
  id: "surrey",
  city: "Surrey",
  async fetch({ mode, sinceDays, limit }) {
    if (mode === "mock") return loadFixture("surrey").map(mapSurrey);
    const since = isoDaysAgo(Math.max(sinceDays, MIN_LOOKBACK)).replace(/-/g, "");
    const feats = await arcgisQuery(LAYER, {
      where: `IssuedDate >= '${since}'`,
      orderBy: "IssuedDate DESC",
      limit, pageSize: 1000, returnGeometry: false,
    });
    return feats
      .map((f) => f.attributes)
      .filter((a) => !isSignPermit(a.WorkDescription))
      .map(mapSurrey);
  },
};
