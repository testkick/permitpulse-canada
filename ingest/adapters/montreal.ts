// Ville de Montréal — "Permis de construction, transformation et démolition" (CKAN datastore)
// https://donnees.montreal.ca/dataset/permis-construction
// French-language fields and descriptions; the classifier handles both languages.
import type { CityAdapter, RawPermit } from "../types";
import { getJSON, isoDaysAgo, loadFixture, num, toDate } from "./_shared";

const CKAN = "https://donnees.montreal.ca/api/3/action";
const RESOURCE = process.env.MONTREAL_RESOURCE_ID ?? "5232a72d-235a-48eb-ae20-bb9d501300ad";

function category(t: string): RawPermit["category"] {
  return /d[ée]molition/i.test(t ?? "") ? "demolition" : null;
}

export function mapMontreal(r: any): RawPermit {
  const type = String(r.description_type_demande ?? "");
  return {
    source: "montreal",
    permit_number: String(r.id_permis ?? r.no_demande),
    city: "Montreal",
    raw_address: String(r.emplacement ?? ""),
    lat: num(r.latitude), lng: num(r.longitude),
    category: category(type),
    status: r.date_emission ? "issued" : "applied",
    work_type_hint: [type, r.code_type_base_demande].filter(Boolean).join(" / "),
    building_type_hint: [r.description_type_batiment, r.description_categorie_batiment].filter(Boolean).join(" / ") || null,
    description: r.nature_travaux ?? null,
    declared_value_cad: num(r.cout_permis_estime ?? r.cout_travaux ?? r.cout),
    dwelling_units: num(r.nb_logements),
    issued_date: toDate(r.date_emission),
    applied_date: toDate(r.date_debut ?? r.date_demande),
    source_url: `https://donnees.montreal.ca/dataset/permis-construction`,
    parties: [],
    raw: r,
  };
}

export const montreal: CityAdapter = {
  id: "montreal",
  city: "Montreal",
  async fetch({ mode, sinceDays, limit }) {
    if (mode === "mock") return loadFixture("montreal").map(mapMontreal);
    const since = isoDaysAgo(sinceDays);
    const url = `${CKAN}/datastore_search?resource_id=${RESOURCE}&sort=${encodeURIComponent("date_emission desc")}&limit=${limit}`;
    const j = await getJSON<any>(url);
    return (j.result.records as any[]).filter((r) => (toDate(r.date_emission) ?? "") >= since).map(mapMontreal);
  },
};
