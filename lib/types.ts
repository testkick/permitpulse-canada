import type { BuildPhase, Product, WorkScope } from "./segmentation";
export type Scale = "single_family" | "multi_family" | "big_building";
export type Status = "applied" | "in_review" | "issued" | "completed";
export type LeadStage = "new" | "contacted" | "quoting" | "won" | "ignored";
export type Role = "owner" | "architect" | "designer" | "general_contractor" | "sub_electrical" | "sub_mechanical" | "sub_plumbing"
  | "glazing_sub" | "flooring_sub" | "millwork_sub" | "procurement_manager" | "developer";

export interface ProjectListItem {
  id: number;
  normalized_address: string;
  city: string;
  province: string;
  postal_code: string | null;
  lat: number | null;
  lng: number | null;
  scale_category: Scale | null;
  work_type: string | null;
  status: Status;
  declared_value_cad: number | null;
  dwelling_units: number | null;
  storeys: number | null;
  last_updated_at: string;
  days_since_update: number;
  permit_count: number;
  roles: Role[];
  lead_stage: LeadStage | null;
  work_scope: WorkScope | null;
  build_phase: BuildPhase | null;
  target_trades: Product[] | null;
  spend: Record<Product, number | null>;
  stakeholders: StakeholderLite[];
}

export interface StakeholderLite {
  role: Role;
  company_name: string | null;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  is_repeat_builder: boolean;
  source: "permit" | "calgary_dp" | "web";
}

export interface Filters {
  scales: Scale[];
  city: string;
  stage: Status | "";
  minValue: number;
  recent: boolean;
  product: Product | "";
  scopes: WorkScope[];
  repeat: boolean;
}

export const SCALE_LABEL: Record<Scale, string> = {
  single_family: "Single-Family", multi_family: "Multi-Family", big_building: "Big Building",
};
export const STATUS_LABEL: Record<Status, string> = {
  applied: "Applied", in_review: "In Review", issued: "Issued", completed: "Completed",
};
export const LEAD_LABEL: Record<LeadStage, string> = {
  new: "New", contacted: "Contacted", quoting: "Quoting", won: "Won", ignored: "Ignored",
};
export const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner", architect: "Architect", designer: "Designer", general_contractor: "General Contractor",
  sub_electrical: "Electrical", sub_mechanical: "Mechanical", sub_plumbing: "Plumbing",
  glazing_sub: "Glazing", flooring_sub: "Flooring", millwork_sub: "Millwork", procurement_manager: "Procurement", developer: "Developer",
};
export const SCALE_COLOR: Record<Scale, string> = { single_family: "#0d9488", multi_family: "#7c3aed", big_building: "#ea580c" };
