import { test } from "node:test";
import assert from "node:assert/strict";
import { buyWindow, classifyProject, estimatedSpend, primaryBuyer, type SegPermit, type SegProject } from "./segmentation";

const NOW = Date.parse("2026-12-16T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW - n * 86_400_000).toISOString().slice(0, 10);
const bp = (o: Partial<SegPermit> = {}): SegPermit => ({ permit_category: "building", status: "issued", raw_description: "", applied_date: null, issued_date: null, ...o });
const P = (o: Partial<SegProject>): SegProject => ({ scale_category: "single_family", work_type: "new_construction", status: "issued", declared_value_cad: 1_000_000, permits: [], ...o });

test("applied building permit with no issue date -> applied_spec", () => {
  const s = classifyProject(P({ status: "applied", permits: [bp({ status: "applied", applied_date: daysAgo(10) })] }), NOW);
  assert.equal(s.build_phase, "applied_spec");
  assert.equal(s.work_scope, "ground_up");
});

test("freshly issued ground-up -> issued_enclosure, windows HOT", () => {
  const s = classifyProject(P({ permits: [bp({ issued_date: daysAgo(12) })] }), NOW);
  assert.equal(s.build_phase, "issued_enclosure");
  assert.deepEqual(buyWindow("windows_doors", s.build_phase, s.work_scope), { hot: true, label: "Window: Enclosure Ready" });
});

test("electrical sub-permit triggers rough_in_electrical; lighting HOT", () => {
  const s = classifyProject(P({ permits: [bp({ issued_date: daysAgo(12) }), bp({ permit_category: "electrical", issued_date: daysAgo(2) })] }), NOW);
  assert.equal(s.build_phase, "rough_in_electrical");
  assert.match(s.phase_reason, /Electrical/);
  assert.equal(buyWindow("lighting", s.build_phase, s.work_scope).hot, true);
  assert.equal(buyWindow("windows_doors", s.build_phase, s.work_scope).hot, false);
});

test("time-based fallback: SF issued 200 days ago -> drywall_finishing; tower issued 200 days ago -> enclosure", () => {
  assert.equal(classifyProject(P({ permits: [bp({ issued_date: daysAgo(200) })] }), NOW).build_phase, "drywall_finishing");
  assert.equal(classifyProject(P({ scale_category: "big_building", permits: [bp({ issued_date: daysAgo(200) })] }), NOW).build_phase, "issued_enclosure");
});

test("TI keywords -> tenant_improvement; windows excluded, flooring HOT at issue", () => {
  const s = classifyProject(P({ scale_category: "big_building", work_type: "renovation",
    permits: [bp({ raw_description: "Tenant improvement to 2nd floor office space", issued_date: daysAgo(5) })] }), NOW);
  assert.equal(s.work_scope, "tenant_improvement");
  assert.deepEqual(s.target_trades, ["flooring_tile", "lighting", "interior_doors_millwork"]);
  assert.equal(buyWindow("flooring_tile", s.build_phase, s.work_scope).label, "Window: TI Fit-Out");
  assert.equal(estimatedSpend("windows_doors", 1_000_000, s.work_scope), 0);
});

test("'interior alteration' on a house is a renovation, not a TI; on an office it is a TI", () => {
  const house = classifyProject(P({ work_type: "renovation", permits: [bp({ raw_description: "Interior alterations to existing single family dwelling", issued_date: daysAgo(3) })] }), NOW);
  assert.equal(house.work_scope, "renovation_addition");
  const office = classifyProject(P({ scale_category: "big_building", work_type: "renovation", permits: [bp({ raw_description: "Interior alterations to office, 4th floor", issued_date: daysAgo(3) })] }), NOW);
  assert.equal(office.work_scope, "tenant_improvement");
});

test("French réaménagement des bureaux is a TI", () => {
  const s = classifyProject(P({ scale_category: "big_building", work_type: "renovation", permits: [bp({ raw_description: "Réaménagement des bureaux, étages 12 à 15", issued_date: daysAgo(1) })] }), NOW);
  assert.equal(s.work_scope, "tenant_improvement");
});

test("completed and demolition-only projects have no target trades", () => {
  assert.deepEqual(classifyProject(P({ status: "completed", permits: [bp({ issued_date: daysAgo(400) })] }), NOW).target_trades, []);
  const demo = classifyProject(P({ work_type: "demolition", permits: [bp({ permit_category: "demolition", issued_date: daysAgo(5) })] }), NOW);
  assert.equal(demo.work_scope, null);
  assert.deepEqual(demo.target_trades, []);
});

test("spend handles null / zero / NaN as pending", () => {
  assert.equal(estimatedSpend("lighting", null, "ground_up"), null);
  assert.equal(estimatedSpend("lighting", 0, "ground_up"), null);
  assert.equal(estimatedSpend("lighting", Number.NaN, "ground_up"), null);
  assert.equal(estimatedSpend("lighting", 2_000_000, "ground_up"), 60_000);
});

test("persona routing with fallback and procurement elevation", () => {
  const st = [{ role: "architect" as const, company_name: "A" }, { role: "designer" as const, company_name: "D" }];
  const r = primaryBuyer("lighting", st, "single_family", 1e6);
  assert.equal(r.stakeholder?.company_name, "A");
  assert.equal(r.fallback, true);
  const none = primaryBuyer("flooring_tile", [], "single_family", 1e6);
  assert.equal(none.stakeholder, null);
  const big = primaryBuyer("windows_doors", [{ role: "general_contractor", company_name: "GC" }, { role: "procurement_manager", company_name: "PM" }], "big_building", 9e6);
  assert.equal(big.stakeholder?.company_name, "PM");
  assert.equal(big.fallback, false);
  const small = primaryBuyer("windows_doors", [{ role: "general_contractor", company_name: "GC" }, { role: "procurement_manager", company_name: "PM" }], "big_building", 2e6);
  assert.equal(small.stakeholder?.company_name, "GC");
});

test("temporary construction power doesn't push a fresh tower to rough-in", () => {
  const s = classifyProject(P({ scale_category: "big_building", permits: [bp({ issued_date: daysAgo(4) }),
    bp({ permit_category: "electrical", raw_description: "Electrical: temporary construction power for new tower", issued_date: daysAgo(1) })] }), NOW);
  assert.equal(s.build_phase, "issued_enclosure");
});
