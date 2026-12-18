// City of Burlington — current development applications map (ArcGIS Server)
// https://mapping.burlington.ca/arcgisweb/rest/services/COB/Development_Apps/MapServer/0
// Points with "Applicant - Address" names and a link to each project page. No type, status or dates.
import type { CityAdapter, RawParty, RawPermit } from "../types";
import { loadFixture } from "./_shared";
import { arcgisQuery, featurePoint } from "./_arcgis";
import { looksLikeCompany } from "../enrich/link";
import { roleFromName } from "../normalize/classify";

const LAYER = "https://mapping.burlington.ca/arcgisweb/rest/services/COB/Development_Apps/MapServer/0";
// Applicants are often the planning consultant or designer rather than the developer
const CONSULTANT = /\b(planning|planners?|consult\w*|solutions|design|architect\w*|engineer\w*|associates|land use|urban)\b/i;

export function mapBurlington(f: { attributes: any; geometry?: any }): RawPermit | null {
  const a = f.attributes;
  const name = String(a.NAME ?? "").trim();
  const location = String(a.LOCATION ?? "").trim() || name.split(" - ").slice(1).join(" - ");
  if (!location) return null;
  const applicant = name.includes(" - ") ? name.split(" - ")[0].trim() : "";
  const parties: RawParty[] = [];
  if (applicant && looksLikeCompany(applicant)) {
    parties.push({ name: applicant, role: roleFromName(applicant, "planning") ?? (CONSULTANT.test(applicant) ? undefined : "developer") });
  }
  const { lat, lng } = featurePoint(f.geometry);
  const website = String(a.PROJECTWEBSITE ?? "").trim();
  return {
    source: "burlington",
    // The project page slug is the city's own stable id for the application
    permit_number: website ? website.replace(/^https?:\/\/(www\.)?burlington\.ca\//i, "").replace(/\/+$/, "") : `DEV-${a.OBJECTID}`,
    city: "Burlington",
    raw_address: location,
    lat, lng,
    category: "planning",
    status: "in_review",
    work_type_hint: "Development application",
    description: `Development application: ${name}`,
    source_url: website || "https://www.burlington.ca/news-and-notices/news-views/current-development-projects/",
    parties,
    raw: a,
  };
}

export const burlington: CityAdapter = {
  id: "burlington",
  city: "Burlington",
  async fetch({ mode, limit }) {
    if (mode === "mock") return loadFixture("burlington").map((a) => mapBurlington({ attributes: a, geometry: a.__geometry })).filter((x): x is RawPermit => !!x);
    const feats = await arcgisQuery(LAYER, { where: "1=1", orderBy: "OBJECTID", limit, pageSize: 1000 });
    return feats.map(mapBurlington).filter((x): x is RawPermit => !!x);
  },
};
