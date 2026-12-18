import test from "node:test";
import assert from "node:assert/strict";
import { richmondhill } from "./richmondhill";
import { newwest } from "./newwest";
import { burlington } from "./burlington";
import { ajax } from "./ajax";
import { dmyToDate, featurePoint } from "./_arcgis";
import { inferBuildPhase } from "../../lib/segmentation";

const opts = { mode: "mock" as const, sinceDays: 14, limit: 100 };

test("geometry + date helpers", () => {
  assert.deepEqual(featurePoint({ x: -79.1, y: 43.2 }), { lat: 43.2, lng: -79.1 });
  assert.deepEqual(featurePoint({ rings: [[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]] }), { lat: 1, lng: 1 });
  assert.deepEqual(featurePoint(null), { lat: null, lng: null });
  assert.equal(dmyToDate("18-Mar-25"), "2025-03-18");
  assert.equal(dmyToDate("6-Apr-2025"), "2025-04-06");
  assert.equal(dmyToDate(null), null);
});

test("richmond hill applications", async () => {
  const [a, b] = await richmondhill.fetch(opts);
  assert.equal(a.category, "planning");
  assert.equal(a.status, "in_review");
  assert.equal(a.applied_date, "2025-03-18");
  assert.equal(a.lat, 43.875);
  assert.match(a.description!, /^Site Plan application: .*156 residential units/);
  assert.deepEqual(a.parties, [{ name: "9861 Yonge Developments Inc", role: "developer" }]);
  assert.equal(b.status, "applied");
  assert.deepEqual(b.parties?.map((p) => p.name), ["York Region Automotive Inc."]); // the person is dropped
});

test("new westminster tracker stages", async () => {
  const rows = await newwest.fetch(opts);
  assert.equal(rows.length, 2); // G "no recent activity" skipped
  const [e, b] = rows;
  assert.equal(e.permit_number, "POG-53");
  assert.equal(e.category, "building");
  assert.equal(e.status, "issued");
  assert.equal(e.issued_date, undefined);
  assert.equal(e.work_type_hint, "Building Permit Issued");
  assert.equal(b.category, "planning");
  assert.equal(b.status, "in_review");
  assert.equal(b.lat, null);
});

test("burlington applications", async () => {
  const [a, b] = await burlington.fetch(opts);
  assert.equal(a.permit_number, "1860Appleby");
  assert.equal(a.raw_address, "1860-1900 Appleby Line");
  assert.deepEqual(a.parties, [{ name: "ICP Developers Inc.", role: "developer" }]);
  assert.equal(a.lng, -79.7886);
  // a planning consultant is not labelled the developer
  assert.deepEqual(b.parties, []);
});

test("build phase for planning-only and undated building permits", () => {
  const base = { scale_category: "big_building" as const, work_type: "new_construction" as const, declared_value_cad: null };
  const plan = inferBuildPhase({ ...base, status: "in_review", permits: [{ permit_category: "planning", status: "in_review", raw_description: "Site plan", applied_date: null, issued_date: null }] }, "ground_up");
  assert.equal(plan.phase, "applied_spec");
  assert.match(plan.reason, /Planning application/);
  const bp = inferBuildPhase({ ...base, status: "issued", permits: [{ permit_category: "building", status: "issued", raw_description: "x", applied_date: null, issued_date: null }] }, "ground_up");
  assert.equal(bp.phase, "issued_enclosure");
  assert.match(bp.reason, /issue date not published/);
});

test("ajax planning applications", async () => {
  const [sp, spa] = await ajax.fetch(opts);
  assert.equal(sp.permit_number, "SP4/13");
  assert.equal(sp.raw_address, "10 Doric St");
  assert.equal(sp.dwelling_units, 10);
  assert.match(sp.description!, /^Site Plan application \(approved\): .*condominium townhouses/);
  assert.deepEqual(sp.parties, [{ name: "2145499 Ontario Inc.", role: "developer" }]);
  assert.equal(spa.status, "in_review");
  assert.deepEqual(spa.parties, []); // folder named after the address
  assert.equal(spa.lat, null);
});

test("greenfield planning sites without a civic number get a location key", async () => {
  const { siteKey } = await import("../normalize/merge");
  const { titleAddress } = await import("../../lib/format");
  const k = siteKey("HARKINS DR", { category: "planning", lat: 43.87123, lng: -79.01267 })!;
  assert.equal(k, "HARKINS DR · SITE 43.871,-79.013");
  assert.equal(titleAddress(k), "Harkins Dr");
  assert.equal(siteKey("HARKINS DR", { category: "building", lat: 43.8, lng: -79 }), null); // permits still need a number
  assert.equal(siteKey("HARKINS DR", { category: "planning", lat: null, lng: null }), null);
});
