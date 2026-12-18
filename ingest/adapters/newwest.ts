// City of New Westminster — "Projects on the Go" development tracker (ArcGIS Online)
// https://services3.arcgis.com/A7O8YnTNtzRPIn7T/arcgis/rest/services/POG/FeatureServer/0
// Each major project with its stage: A pre-application → B under review → C council → D rezoning/DP approved
// → E building permit issued → F final inspection → G no recent activity. No values or developer names.
import type { CityAdapter, RawPermit } from "../types";
import { loadFixture } from "./_shared";
import { arcgisQuery, epochToDate, featurePoint } from "./_arcgis";

const LAYER = "https://services3.arcgis.com/A7O8YnTNtzRPIn7T/arcgis/rest/services/POG/FeatureServer/0";

export function mapNewWest(f: { attributes: any; geometry?: any }): RawPermit | null {
  const a = f.attributes;
  const stage = String(a.Status ?? "").trim().charAt(0).toUpperCase();
  if (!stage || stage === "G") return null; // no recent activity
  const { lat, lng } = featurePoint(f.geometry);
  const built = stage === "E" || stage === "F";
  const type = String(a.Project_Type ?? "");
  return {
    source: "newwest",
    // Item is the tracker's stable project id; the category changes once the building permit is issued,
    // so the planning record and the building record sit side by side in the project timeline.
    permit_number: `POG-${a.Item}`,
    city: "New Westminster",
    raw_address: String(a.Project_Address ?? ""),
    lat, lng,
    category: built ? "building" : "planning",
    status: stage === "F" ? "completed" : stage === "E" ? "issued" : stage === "A" ? "applied" : "in_review",
    work_type_hint: String(a.Status_Edit ?? "").replace(/^[A-G]\d?\s+/, "") || null,
    building_type_hint: type || null,
    description: [a.Project_Name, a.Project_Description].filter(Boolean).join(" — ") || null,
    // Last_Updated is when the city edited the record, not an application or issue date
    applied_date: built ? null : epochToDate(a.Last_Updated),
    source_url: a.Hyperlink || a.Link || "https://experience.arcgis.com/experience/c30fde314b964efaa1623e099be8da40",
    parties: [],
    raw: { ...a, files: a.Files },
  };
}

export const newwest: CityAdapter = {
  id: "newwest",
  city: "New Westminster",
  async fetch({ mode, limit }) {
    if (mode === "mock") return loadFixture("newwest").map((a) => mapNewWest({ attributes: a, geometry: a.__geometry })).filter((x): x is RawPermit => !!x);
    const feats = await arcgisQuery(LAYER, { where: "1=1", orderBy: "OBJECTID", limit, pageSize: 1000 });
    return feats.map(mapNewWest).filter((x): x is RawPermit => !!x);
  },
};
