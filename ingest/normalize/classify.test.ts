import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyWithRules } from "./classify";
import type { RawPermit } from "../types";

const P = (o: Partial<RawPermit>): RawPermit => ({ source: "t", permit_number: "1", city: "Toronto", raw_address: "1 A St", raw: {}, ...o });

test("tower is big_building, new construction", () => {
  const c = classifyWithRules(P({ work_type_hint: "New Building", description: "New 32 storey residential tower with 410 dwelling units" }));
  assert.equal(c.scale_category, "big_building");
  assert.equal(c.work_type, "new_construction");
  assert.equal(c.storeys, 32);
});

test("fourplex conversion is multi_family renovation", () => {
  const c = classifyWithRules(P({ work_type_hint: "Additions/Alterations / Interior Alterations", description: "Convert house to fourplex" }));
  assert.equal(c.scale_category, "multi_family");
  assert.equal(c.work_type, "renovation");
});

test("house with secondary suite stays single_family", () => {
  const c = classifyWithRules(P({ description: "New single family dwelling with secondary suite", dwelling_units: 2 }));
  assert.equal(c.scale_category, "single_family");
});

test("French: construction de maison unifamiliale", () => {
  const c = classifyWithRules(P({ city: "Montreal", work_type_hint: "Construction", description: "Construction d'une maison unifamiliale isolée de 2 étages. Entrepreneur général: Habitations X Inc." }));
  assert.equal(c.scale_category, "single_family");
  assert.equal(c.work_type, "new_construction");
  assert.deepEqual(c.stakeholders[0], { name: "Habitations X Inc", role: "general_contractor" });
});

test("trade permit category + contractor extraction", () => {
  const c = classifyWithRules(P({ description: "Plumbing and drains for tower. Plumbing contractor: Bayview Plumbing Co." }));
  assert.equal(c.permit_category, "plumbing");
  assert.ok(c.stakeholders.some((s) => s.role === "sub_plumbing" && s.name.startsWith("Bayview")));
  assert.ok(!c.stakeholders.some((s) => s.role === "general_contractor"));
});
