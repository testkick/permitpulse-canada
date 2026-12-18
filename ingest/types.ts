// Shared contracts for the ingestion pipeline.
// Adapters turn each city's open-data shape into RawPermit; the normalizer does everything else.

export type ScaleCategory = "single_family" | "multi_family" | "big_building";
export type WorkType = "new_construction" | "renovation" | "addition" | "demolition";
export type ProjectStatus = "applied" | "in_review" | "issued" | "completed";
export type PermitCategory = "building" | "electrical" | "plumbing" | "mechanical" | "demolition" | "planning";
export type StakeholderRole =
  | "owner" | "architect" | "designer" | "general_contractor"
  | "sub_electrical" | "sub_mechanical" | "sub_plumbing"
  | "glazing_sub" | "flooring_sub" | "millwork_sub" | "procurement_manager" | "developer";

export const CITY_PROVINCE: Record<string, string> = {
  Vancouver: "BC", Toronto: "ON", Calgary: "AB", Edmonton: "AB", Montreal: "QC",
  Surrey: "BC", Mississauga: "ON", Brampton: "ON", Burnaby: "BC", Vaughan: "ON",
  "Richmond Hill": "ON", "New Westminster": "BC", Burlington: "ON", Ajax: "ON",
};

export interface RawParty {
  name: string;
  role?: StakeholderRole;          // when the source labels it (e.g. Vancouver "buildingcontractor")
  contact_name?: string;
  phone?: string;
  email?: string;
  website?: string;
}

/** One permit row, in a city-agnostic shape. Only `source`, `permit_number`, `raw_address`, `city` are required. */
export interface RawPermit {
  source: string;                  // adapter id
  permit_number: string;
  city: string;                    // canonical city name (keys of CITY_PROVINCE)
  raw_address: string;
  postal_code?: string | null;
  lat?: number | null;
  lng?: number | null;
  category?: PermitCategory | null;      // if the source makes it obvious
  status?: ProjectStatus | null;
  work_type_hint?: string | null;        // raw source text, e.g. "Addition / Alteration"
  building_type_hint?: string | null;    // raw source text, e.g. "Multiple Dwelling", "Apartment Building"
  description?: string | null;
  declared_value_cad?: number | null;
  dwelling_units?: number | null;
  floor_area_sqm?: number | null;
  storeys?: number | null;
  applied_date?: string | null;          // ISO date
  issued_date?: string | null;
  source_url?: string | null;
  parties?: RawParty[];
  raw: unknown;                          // original row, stored as permits.raw_json
}

export interface CityAdapter {
  id: string;
  city: string;
  /** Pull permits changed in the last `sinceDays`. `mode: "mock"` must not touch the network. */
  fetch(opts: { mode: "live" | "mock"; sinceDays: number; limit: number }): Promise<RawPermit[]>;
}

export interface Classification {
  scale_category: ScaleCategory;
  work_type: WorkType;
  permit_category: PermitCategory;
  storeys?: number | null;
  dwelling_units?: number | null;
  stakeholders: { name: string; role: StakeholderRole; contact_name?: string | null }[];
  source: "llm" | "rules";
}
