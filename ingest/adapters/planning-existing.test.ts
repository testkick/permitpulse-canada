import test from "node:test";
import assert from "node:assert/strict";
import { torontoDev } from "./toronto_dev";
import { calgaryLoc, calgaryDp } from "./calgary_plan";
import { edmontonDp } from "./edmonton_dp";
import { mississaugaSp, mississaugaOz } from "./mississauga_sp";
import { mtmToLatLng } from "./_planning";
import { normalizeAddress } from "../normalize/address";

const opts = { mode: "mock" as const, sinceDays: 14, limit: 100 };

test("MTM zone 10 → WGS84 (229 Consumers Rd, Toronto)", () => {
  const p = mtmToLatLng(318332.312, 4847672.176)!;
  // Consumers Rd business park, just south of Hwy 401 near Victoria Park Ave
  assert.ok(Math.abs(p.lat - 43.7689) < 0.0005, `lat ${p.lat}`);
  assert.ok(Math.abs(p.lng + 79.3319) < 0.0005, `lng ${p.lng}`);
  assert.deepEqual(mtmToLatLng(304800, 4984944.378 * 0.9999), { lat: 45, lng: -79.5 }); // on the central meridian
  assert.equal(mtmToLatLng(0, 0), null);
});

test("toronto development applications", async () => {
  const [oz, sa] = await torontoDev.fetch(opts);
  assert.equal(oz.category, "planning");
  assert.equal(oz.status, "applied");
  assert.equal(normalizeAddress(oz.raw_address).key, "229 CONSUMERS RD");
  assert.match(oz.description!, /Official Plan \/ Rezoning application/);
  assert.equal(oz.postal_code, null);
  assert.equal(sa.status, "in_review");
  assert.match(sa.description!, /512 residential units/);
  assert.deepEqual(sa.parties, []);
});

test("calgary land use + development permits", async () => {
  const [a, b] = await calgaryLoc.fetch(opts);
  assert.deepEqual(a.parties, []); // planning consultant, not the developer
  assert.equal(a.status, "applied");
  assert.match(a.description!, /M-H3 f8\.5h56 → M-H3/);
  assert.equal(b.raw_address, "19019 88 ST SE");
  assert.deepEqual(b.parties, [{ name: "Brookfield Residential Properties Inc", role: "developer" }]);
  const [dp] = await calgaryDp.fetch(opts);
  assert.equal(dp.category, "planning");
  assert.equal(dp.lat, 51.155);
  assert.equal(dp.parties?.[0].name, "ORION COMMERCIAL CONSTRUCTION");
});

test("edmonton major development permits", async () => {
  const [r] = await edmontonDp.fetch(opts);
  assert.equal(r.status, "in_review");
  assert.equal(normalizeAddress(r.raw_address).key, "5335 112 AVE NW");
  assert.match(r.description!, /^Development permit approved: .*84 Dwellings/);
});

test("mississauga site plans", async () => {
  const [a, b] = await mississaugaSp.fetch(opts);
  assert.equal(a.dwelling_units, 610);
  assert.deepEqual(a.parties, [{ name: "Edenshaw Developments Limited", role: "developer" }]);
  assert.equal(a.applied_date, "2026-01-01");
  assert.equal(b.floor_area_sqm, 12500);
  assert.deepEqual(b.parties, []); // consultant
  assert.equal(b.lat, null);
});

test("mississauga rezonings", async () => {
  const [h, oz] = await mississaugaOz.fetch(opts);
  assert.equal(h.source, "mississauga_oz");
  assert.equal(h.description, "Removal Of 'H' Holding Symbol application (approved): Four mixed use buildings (31, 42, 60 and 72-storeys)");
  assert.equal(h.dwelling_units, 1967);
  assert.deepEqual(h.parties, []); // planning consultant
  assert.equal(oz.work_type_hint, "Rezoning And/Or OPA application");
  assert.deepEqual(oz.parties, [{ name: "Daniels Corporation", role: "developer" }]);
});
