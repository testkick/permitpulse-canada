// City of Brampton — "Building Permits" (ArcGIS Server FeatureServer, live, includes applications)
// https://maps1.brampton.ca/arcgis/rest/services/BuildingPermit/Building_Permits/FeatureServer/0
// Has point geometry, status, builder + contractor names, GFA, dwellings, storeys. No construction value.
import type { CityAdapter, RawParty, RawPermit } from "../types";
import { isoDaysAgo, loadFixture, mapStatus, num } from "./_shared";
import { arcDate, arcgisQuery, epochToDate, isSignPermit } from "./_arcgis";

const LAYER = "https://maps1.brampton.ca/arcgis/rest/services/BuildingPermit/Building_Permits/FeatureServer/0";

function category(a: any): RawPermit["category"] {
  const s = `${a.SUBDESC ?? ""} ${a.WORKDESC ?? ""}`.toLowerCase();
  if (s.includes("demoli")) return "demolition";
  if (s.includes("plumb") || s.includes("site service") || s.includes("drain")) return "plumbing";
  if (s.includes("hvac") || s.includes("mechanical")) return "mechanical";
  if (s.includes("electric")) return "electrical";
  return null;
}

export function mapBrampton(f: { attributes: any; geometry?: any }): RawPermit {
  const a = f.attributes;
  const addr = String(a.ADDRESS ?? "");
  const postal = /\b([A-Z]\d[A-Z])\s?(\d[A-Z]\d)\s*$/i.exec(addr);
  const parties: RawParty[] = [];
  if (a.CONTRACTOR) parties.push({ name: String(a.CONTRACTOR).trim(), role: "general_contractor" });
  if (a.BUILDER && String(a.BUILDER).trim().toUpperCase() !== String(a.CONTRACTOR ?? "").trim().toUpperCase())
    parties.push({ name: String(a.BUILDER).trim(), role: "developer" });
  const status = mapStatus(a.STATUSDESC);
  return {
    source: "brampton",
    permit_number: String(a.PERMITNUMBER).trim(),
    city: "Brampton",
    raw_address: addr,
    postal_code: postal ? `${postal[1]} ${postal[2]}`.toUpperCase() : null,
    lat: num(f.geometry?.y), lng: num(f.geometry?.x),
    category: category(a),
    status: status ?? (a.ISSUEDATE ? "issued" : "applied"),
    work_type_hint: a.WORKDESC ?? null,
    building_type_hint: a.SUBDESC ?? null,
    description: [a.SUBDESC, a.WORKDESC].filter(Boolean).join(" – ") || null,
    declared_value_cad: null,
    dwelling_units: num(a.DWELLINGS),
    floor_area_sqm: num(a.GFA),
    storeys: num(a.STOREYS),
    applied_date: epochToDate(a.INDATE),
    issued_date: epochToDate(a.ISSUEDATE),
    source_url: `${LAYER}/query?where=${encodeURIComponent(`PERMITNUMBER='${String(a.PERMITNUMBER).replace(/'/g, "''")}'`)}&outFields=*&f=html`,
    parties,
    raw: a,
  };
}

/**
 * One permit can appear on several rows (one per address point / sub-description). Collapse them
 * deterministically so repeated runs produce the same record and the merge sees it as unchanged.
 */
export function dedupeBrampton(rows: RawPermit[]): RawPermit[] {
  const groups = new Map<string, RawPermit[]>();
  for (const r of rows) groups.set(r.permit_number, [...(groups.get(r.permit_number) ?? []), r]);
  return [...groups.values()].map((g) => {
    if (g.length === 1) return g[0];
    const sorted = [...g].sort((a, b) => Number((b.raw as any).OBJECTID ?? 0) - Number((a.raw as any).OBJECTID ?? 0));
    const base = sorted[0];
    const descs = [...new Set(g.map((r) => r.description).filter(Boolean))].sort();
    const parties = new Map<string, NonNullable<RawPermit["parties"]>[number]>();
    for (const r of sorted) for (const p of r.parties ?? []) if (!parties.has(p.name.toUpperCase())) parties.set(p.name.toUpperCase(), p);
    const issued = g.map((r) => r.issued_date).filter(Boolean).sort()[0] ?? null;
    return {
      ...base,
      description: descs.join("; ") || null,
      issued_date: issued,
      status: issued ? (g.some((r) => r.status === "completed") ? "completed" : "issued") : base.status,
      dwelling_units: Math.max(0, ...g.map((r) => r.dwelling_units ?? 0)) || null,
      floor_area_sqm: Math.max(0, ...g.map((r) => r.floor_area_sqm ?? 0)) || null,
      parties: [...parties.values()],
    };
  });
}

export const brampton: CityAdapter = {
  id: "brampton",
  city: "Brampton",
  async fetch({ mode, sinceDays, limit }) {
    if (mode === "mock") return loadFixture("brampton").map((a) => mapBrampton({ attributes: a, geometry: a.__geometry }));
    const since = arcDate(isoDaysAgo(sinceDays));
    const notSigns = "(SUBDESC IS NULL OR (SUBDESC NOT LIKE '%Mobile%' AND SUBDESC NOT LIKE '%Sign%'))";
    const feats = await arcgisQuery(LAYER, {
      where: `(ISSUEDATE >= ${since} OR INDATE >= ${since}) AND ${notSigns}`,
      orderBy: "INDATE DESC",
      limit, pageSize: 1000,
    });
    return dedupeBrampton(feats.filter((f) => !isSignPermit(f.attributes.SUBDESC)).map(mapBrampton));
  },
};
