// City of Richmond Hill — active development applications (ArcGIS Online, from the city's application map)
// https://services5.arcgis.com/cu2HFDk7AqvG7e31/arcgis/rest/services/Development_Applications_view_-_Active_Applications/FeatureServer/0
// Planning stage, before any building permit: site plan, subdivision, condo, zoning and official plan applications,
// with the owner (usually the developer), a project description and parcel polygons.
// Committee of Adjustment files (minor variances, consents) are skipped: mostly single-lot residential.
import type { CityAdapter, RawParty, RawPermit } from "../types";
import { loadFixture } from "./_shared";
import { arcgisQuery, dmyToDate, featurePoint } from "./_arcgis";
import { looksLikeCompany } from "../enrich/link";

const LAYER = "https://services5.arcgis.com/cu2HFDk7AqvG7e31/arcgis/rest/services/Development_Applications_view_-_Active_Applications/FeatureServer/0";

function status(s: string): RawPermit["status"] {
  if (/received/i.test(s)) return "applied";
  return "in_review"; // In Process, Pending with Customer
}

export function mapRichmondHill(f: { attributes: any; geometry?: any }): RawPermit {
  const a = f.attributes;
  const { lat, lng } = featurePoint(f.geometry);
  // OWNER can list several parties: "York Region Automotive Inc., Vassos, Steve" — keep the companies only
  const owners = String(a.OWNER ?? "").split(/\s*[,;&]\s*(?=[A-Z0-9])/).map((s) => s.trim()).filter((s) => s && looksLikeCompany(s));
  const parties: RawParty[] = [...new Set(owners)].map((name) => ({ name, role: "developer" as const }));
  const type = String(a.APPLICATIONTYPE ?? "");
  return {
    source: "richmondhill",
    permit_number: String(a.FILENUMBER).trim(),
    city: "Richmond Hill",
    raw_address: String(a.ADDRESS ?? ""),
    lat, lng,
    category: "planning",
    status: status(String(a.STATUS ?? "")),
    work_type_hint: `${type} application`,
    building_type_hint: null,
    description: [`${type} application`, a.DESCRIPTIONOFAPPLICATION].filter(Boolean).join(": "),
    applied_date: dmyToDate(a.APPLICATIONRECEIVEDDATE),
    source_url: "https://experience.arcgis.com/experience/495f8d24507c42a2bcb182ad2710490e",
    parties,
    raw: a,
  };
}

export const richmondhill: CityAdapter = {
  id: "richmondhill",
  city: "Richmond Hill",
  async fetch({ mode, limit }) {
    if (mode === "mock") return loadFixture("richmondhill").map((a) => mapRichmondHill({ attributes: a, geometry: a.__geometry }));
    const feats = await arcgisQuery(LAYER, {
      where: "APPLICATIONTYPE NOT IN ('Minor Variance','Consent') AND STATUS <> 'Inactive'",
      orderBy: "OBJECTID DESC", limit, pageSize: 1000,
    });
    return feats.filter((f) => f.attributes.FILENUMBER && f.attributes.ADDRESS).map(mapRichmondHill);
  },
};
