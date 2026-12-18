// Supplier segmentation & lead prioritization: deterministic, no I/O, safe to import on server or client.
//
//   classifyProject()  -> work_scope, build_phase (+ reason), target_trades     (stored by the worker)
//   estimatedSpend()   -> per-category $ from declared value                      (mirrors the DB generated columns)
//   buyWindow()        -> is this project in the HOT buy window for a product?
//   primaryBuyer()     -> which linked stakeholder to call for a product
//
// Messy-data rules of thumb: trust explicit signals (status, trade permits, keywords) first, then
// fall back to elapsed time since the building permit was issued, scaled by project size.

export type Product = "windows_doors" | "flooring_tile" | "lighting" | "interior_doors_millwork";
export type WorkScope = "ground_up" | "tenant_improvement" | "renovation_addition";
export type BuildPhase = "applied_spec" | "issued_enclosure" | "rough_in_electrical" | "drywall_finishing" | "completed";
export type SegRole =
  | "owner" | "architect" | "designer" | "general_contractor" | "sub_electrical" | "sub_mechanical" | "sub_plumbing"
  | "glazing_sub" | "flooring_sub" | "millwork_sub" | "procurement_manager" | "developer";

export const PRODUCTS: Product[] = ["windows_doors", "flooring_tile", "lighting", "interior_doors_millwork"];
export const PRODUCT_LABEL: Record<Product, string> = {
  windows_doors: "Windows & Doors", flooring_tile: "Flooring & Tile", lighting: "Lighting", interior_doors_millwork: "Interior Doors",
};
export const SPEND_RATE: Record<Product, number> = { windows_doors: 0.06, flooring_tile: 0.05, lighting: 0.03, interior_doors_millwork: 0.04 };
export const SPEND_COLUMN: Record<Product, string> = {
  windows_doors: "spend_windows_doors", flooring_tile: "spend_flooring_tile", lighting: "spend_lighting",
  interior_doors_millwork: "spend_interior_doors_millwork",
};
export const SCOPE_LABEL: Record<WorkScope, string> = {
  ground_up: "Ground-Up", tenant_improvement: "Commercial TI", renovation_addition: "Renovation",
};
export const PHASE_LABEL: Record<BuildPhase, string> = {
  applied_spec: "Applied / Spec", issued_enclosure: "Issued / Enclosure", rough_in_electrical: "Rough-In",
  drywall_finishing: "Drywall / Finishing", completed: "Completed",
};
const PHASE_ORDER: BuildPhase[] = ["applied_spec", "issued_enclosure", "rough_in_electrical", "drywall_finishing", "completed"];

export interface SegPermit {
  permit_category: string;            // building | electrical | plumbing | mechanical | demolition | planning
  status: string | null;              // applied | in_review | issued | completed
  raw_description: string | null;
  applied_date: string | Date | null;
  issued_date: string | Date | null;
}
export interface SegProject {
  scale_category: "single_family" | "multi_family" | "big_building" | null;
  work_type: "new_construction" | "renovation" | "addition" | "demolition" | null;
  status: "applied" | "in_review" | "issued" | "completed";
  declared_value_cad: number | null;
  permits: SegPermit[];
}
export interface Segmentation {
  work_scope: WorkScope | null;
  build_phase: BuildPhase;
  phase_reason: string;
  target_trades: Product[];
}

// ---------- work scope ----------

// Always a TI, whatever the building
const STRONG_TI = /\b(tenant improvements?|ti\b|t\.i\.|fit[- ]?outs?|leasehold improvements?|tenant (fit|finish|space)|demising|r[ée]am[ée]nagement|am[ée]nagement (commercial|de bureaux|int[ée]rieur commercial))/i;
// TI only in a non-residential context (spec: "interior alteration", "office fit-out")
const WEAK_TI = /\b(interior alterations?|interior renovations?|office|retail|restaurant|store ?front|commercial unit|clinic|salon|bureaux?|commerce|cafe|bank)\b/i;
const RESIDENTIAL = /\b(dwelling|house|home|residential|suite|townhouse|duplex|triplex|fourplex|multiplex|apartment|condo|laneway|basement|garage|deck|logements?|unifamiliale|habitation)\b/i;
const COMMERCIAL = /\b(commercial|office|retail|restaurant|industrial|warehouse|institutional|hotel|clinic|tenant|bureaux?|commerce|store)\b/i;

export function inferWorkScope(p: SegProject): WorkScope | null {
  const text = p.permits.map((x) => x.raw_description ?? "").join(" \n ");
  const buildingPermits = p.permits.filter((x) => x.permit_category === "building");
  if (p.work_type === "demolition" && buildingPermits.length === 0) return null; // demolition only: no supply scope yet
  if (STRONG_TI.test(text)) return "tenant_improvement";
  const nonResidential = p.scale_category === "big_building" ? !RESIDENTIAL.test(text) || COMMERCIAL.test(text) : COMMERCIAL.test(text) && !RESIDENTIAL.test(text);
  if (p.work_type !== "new_construction" && WEAK_TI.test(text) && nonResidential) return "tenant_improvement";
  if (p.work_type === "new_construction") return "ground_up";
  return "renovation_addition";
}

// ---------- build phase ----------

const DAY = 86_400_000;
const toTime = (d: string | Date | null) => (d ? new Date(d).getTime() : NaN);

/** Days after the building permit is issued at which each later phase typically starts. */
function timeline(scope: WorkScope | null, scale: SegProject["scale_category"]): { rough: number; finish: number } {
  if (scope === "tenant_improvement") return { rough: 21, finish: 60 };
  if (scope === "renovation_addition") return scale === "big_building" ? { rough: 45, finish: 120 } : { rough: 30, finish: 75 };
  if (scale === "big_building") return { rough: 365, finish: 600 };
  if (scale === "multi_family") return { rough: 150, finish: 270 };
  return { rough: 90, finish: 150 }; // single-family ground-up
}

export function inferBuildPhase(p: SegProject, scope: WorkScope | null, now = Date.now()): { phase: BuildPhase; reason: string } {
  if (p.status === "completed") return { phase: "completed", reason: "Permit closed / completed" };

  const building = p.permits.filter((x) => x.permit_category === "building" || x.permit_category === "demolition");
  // Some sources (New Westminster's project tracker) say a building permit is issued without publishing the date
  const issuedBuilding = building.filter((x) => x.issued_date || x.status === "issued")
    .sort((a, b) => (toTime(a.issued_date) || Infinity) - (toTime(b.issued_date) || Infinity));
  const planning = p.permits.filter((x) => x.permit_category === "planning");
  // Temporary/construction power and site-service permits arrive at the very start, so they don't signal rough-in
  const EARLY_TRADE = /\b(temporary|temp\.?|construction power|site services?|service connection|water service|sewer connection|hydrant)\b/i;
  const trades = p.permits.filter((x) => ["electrical", "plumbing", "mechanical"].includes(x.permit_category) && !EARLY_TRADE.test(x.raw_description ?? ""));
  const electrical = trades.filter((x) => x.permit_category === "electrical");

  // No issued building permit yet -> design/spec stage (lighting gets specified here)
  if (!issuedBuilding.length && !trades.some((t) => t.issued_date)) {
    const reason = building.length ? "Building permit applied, not yet issued"
      : planning.length ? "Planning application in progress — design and specs are being set"
      : "Only trade permits on file, none issued";
    return { phase: "applied_spec", reason };
  }

  const tl = timeline(scope, p.scale_category);
  const firstIssued = issuedBuilding.length ? toTime(issuedBuilding[0].issued_date) : NaN;
  const days = Number.isFinite(firstIssued) ? Math.max(0, Math.floor((now - firstIssued) / DAY)) : null;

  let phase: BuildPhase = "issued_enclosure";
  let reason = days == null ? (issuedBuilding.length ? "Building permit issued (issue date not published)" : "Trade permit issued") : days === 0 ? "Building permit issued today" : `Building permit issued ${days} day${days === 1 ? "" : "s"} ago`;
  if (days != null && days >= tl.finish) { phase = "drywall_finishing"; reason += " (typical finishing stage for this scope)"; }
  else if (days != null && days >= tl.rough) { phase = "rough_in_electrical"; reason += " (typical rough-in stage for this scope)"; }

  // Explicit trade evidence beats the clock: an electrical (or plumbing/mechanical) sub-permit means rough-in has begun
  if (trades.length && PHASE_ORDER.indexOf(phase) < PHASE_ORDER.indexOf("rough_in_electrical")) {
    phase = "rough_in_electrical";
    reason = `${electrical.length ? "Electrical" : trades[0].permit_category[0].toUpperCase() + trades[0].permit_category.slice(1)} sub-permit filed`;
  }
  // Trade permit issued long enough ago that finishes are likely under way
  const lastTradeIssued = Math.max(...trades.map((t) => toTime(t.issued_date)).filter(Number.isFinite), -Infinity);
  if (Number.isFinite(lastTradeIssued) && phase === "rough_in_electrical") {
    const tradeDays = Math.floor((now - lastTradeIssued) / DAY);
    const gap = Math.max(30, tl.finish - tl.rough);
    if (tradeDays >= gap) { phase = "drywall_finishing"; reason = `Trade permits issued ${tradeDays} days ago (rough-in likely done)`; }
  }
  return { phase, reason };
}

// ---------- target trades ----------

export function targetTrades(p: SegProject, scope: WorkScope | null, phase: BuildPhase): Product[] {
  if (phase === "completed" || scope === null) return [];
  return scope === "tenant_improvement" ? PRODUCTS.filter((x) => x !== "windows_doors") : [...PRODUCTS];
}

export function classifyProject(p: SegProject, now = Date.now()): Segmentation {
  const work_scope = inferWorkScope(p);
  const { phase, reason } = inferBuildPhase(p, work_scope, now);
  return { work_scope, build_phase: phase, phase_reason: reason, target_trades: targetTrades(p, work_scope, phase) };
}

// ---------- spend ----------

/** Mirrors the DB generated columns. null = "Est. Spend Pending". */
export function estimatedSpend(product: Product, declared: number | null | undefined, scope: WorkScope | null, workType?: string | null): number | null {
  if (declared == null || !Number.isFinite(declared) || declared <= 0 || workType === "demolition") return null;
  if (product === "windows_doors" && scope === "tenant_improvement") return 0;
  return Math.round(declared * SPEND_RATE[product] * 100) / 100;
}

// ---------- buy windows ----------

export interface BuyWindow { hot: boolean; label: string | null }

export function buyWindow(product: Product, phase: BuildPhase | null, scope: WorkScope | null): BuyWindow {
  const cold = { hot: false, label: null };
  if (!phase) return cold;
  switch (product) {
    case "windows_doors":
      return phase === "issued_enclosure" && scope !== "tenant_improvement" ? { hot: true, label: "Window: Enclosure Ready" } : cold;
    case "lighting":
      if (phase === "applied_spec") return { hot: true, label: "Window: Spec Stage" };
      if (phase === "rough_in_electrical") return { hot: true, label: "Window: Electrical Rough-In" };
      return cold;
    case "flooring_tile":
      if (phase === "drywall_finishing") return { hot: true, label: "Window: Finishes Stage" };
      if (phase === "issued_enclosure" && scope === "tenant_improvement") return { hot: true, label: "Window: TI Fit-Out" };
      return cold;
    case "interior_doors_millwork":
      return phase === "drywall_finishing" ? { hot: true, label: "Window: Finishes Stage" } : cold;
  }
}

// ---------- buyer persona routing ----------

export const PERSONA_ROLES: Record<Product, SegRole[]> = {
  windows_doors: ["general_contractor", "glazing_sub", "architect"],
  lighting: ["sub_electrical", "architect", "designer"],
  flooring_tile: ["general_contractor", "flooring_sub", "designer"],
  interior_doors_millwork: ["general_contractor", "millwork_sub", "architect"],
};

export interface PersonaStakeholder { role: SegRole; company_name: string | null }

/**
 * The stakeholder to call for this product: first populated role in the product's priority list.
 * For big buildings over $5M a procurement manager, if named, goes first.
 * `fallback` is true when the top-priority role wasn't on the permit and we used the next one.
 */
export function primaryBuyer<T extends PersonaStakeholder>(
  product: Product, stakeholders: T[], scale: SegProject["scale_category"], declared: number | null,
): { stakeholder: T | null; role: SegRole; fallback: boolean } {
  const order = [...PERSONA_ROLES[product]];
  if (scale === "big_building" && (declared ?? 0) > 5_000_000) order.unshift("procurement_manager");
  for (let i = 0; i < order.length; i++) {
    const hit = stakeholders.find((s) => s.role === order[i]);
    if (hit) return { stakeholder: hit, role: order[i], fallback: i > (order[0] === "procurement_manager" ? 1 : 0) };
  }
  return { stakeholder: null, role: PERSONA_ROLES[product][0], fallback: false };
}
