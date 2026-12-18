import test from "node:test";
import assert from "node:assert/strict";
import { mississauga } from "./mississauga";
import { brampton, dedupeBrampton } from "./brampton";
import { surrey } from "./surrey";
import { epochToDate, isSignPermit, ymdToDate, firstLine } from "./_arcgis";
import { normalizeAddress } from "../normalize/address";
import { citiesForFilter, groupCities, regionOf } from "../../lib/regions";

const opts = { mode: "mock" as const, sinceDays: 14, limit: 100 };

test("arcgis helpers", () => {
  assert.equal(epochToDate(1795996800000), "2026-11-30"); // Mississauga: midnight UTC
  assert.equal(epochToDate(1797483600000), "2026-12-17"); // Brampton: midnight Toronto (05:00 UTC)
  assert.equal(ymdToDate("20261202"), "2026-12-02");
  assert.equal(ymdToDate("bad"), null);
  assert.equal(firstLine("Acme Ltd.\n1 Main St"), "Acme Ltd.");
  assert.ok(isSignPermit("Class A-Mobile"));
  assert.ok(isSignPermit("Fascia/Projecting Sign"));
  assert.ok(!isSignPermit("Alteration (Renovation)"));
});

test("mississauga mapping", async () => {
  const [a, b] = await mississauga.fetch(opts);
  assert.equal(a.city, "Mississauga");
  assert.equal(a.permit_number, "BP 3ALT 26-3698");
  assert.equal(a.issued_date, "2026-11-30");
  assert.equal(a.declared_value_cad, 434314);
  assert.equal(a.status, "issued");
  assert.equal(a.lat, 43.52450656);
  assert.equal(b.category, "plumbing");
  assert.equal(normalizeAddress(a.raw_address).key, normalizeAddress("3800 Laird Road").key);
});

test("brampton mapping", async () => {
  const [a, b] = await brampton.fetch(opts);
  assert.equal(a.status, "applied");
  assert.equal(a.applied_date, "2026-12-17");
  assert.equal(a.postal_code, "L6Y 0E3");
  assert.ok(Math.abs(a.lng! + 79.7992) < 0.001);
  assert.equal(a.category, "plumbing"); // site servicing
  assert.equal(b.status, "issued");
  assert.equal(b.floor_area_sqm, 412.5);
  assert.deepEqual(b.parties?.map((p) => p.role), ["general_contractor", "developer"]);
});

test("surrey mapping", async () => {
  const [, b] = await surrey.fetch(opts);
  assert.equal(b.issued_date, "2026-12-01");
  assert.equal(b.lat, null);
  assert.equal(b.dwelling_units, 96);
  assert.deepEqual(b.parties, [
    { name: "Example Builders Ltd.", role: "general_contractor" },
    { name: "Example Architecture Inc." },
  ]);
});

test("regions", () => {
  assert.equal(regionOf("Surrey"), "Metro Vancouver");
  assert.equal(regionOf("Brampton"), "Greater Toronto Area");
  assert.deepEqual(citiesForFilter("Calgary"), ["Calgary"]);
  assert.ok(citiesForFilter("region:Greater Toronto Area").includes("Mississauga"));
  const g = groupCities([{ city: "Mississauga", n: 5 }, { city: "Toronto", n: 3 }, { city: "Calgary", n: 9 }, { city: "Brampton", n: 7 }]);
  assert.deepEqual(g.map((x) => x.region), ["Greater Toronto Area", "Calgary"]);
  assert.deepEqual(g[0].cities.map((c) => c.city), ["Toronto", "Brampton", "Mississauga"]);
  assert.equal(g[0].n, 15);
});

test("suburban address forms", () => {
  assert.equal(normalizeAddress("8511 Heritage Rd, Brampton, ON, L6Y 0E3").key, "8511 HERITAGE RD");
  assert.equal(normalizeAddress("140 Great Lakes Dr, 127, Brampton, ON, L6R 2K7").key, "140 GREAT LAKES DR");
  const s = normalizeAddress("180 - 9655 King George Blvd");
  assert.equal(s.key, "9655 KING GEORGE BLVD");
  assert.equal(s.unit, "180");
  assert.equal(normalizeAddress("6221 130B St").key, "6221 130B ST");
  assert.deepEqual(normalizeAddress("A - 10095 179 St"), { key: "10095 179 ST", unit: "A", postal_code: null });
  assert.equal(normalizeAddress("B-1234 King George Blvd").key, "1234 KING GEORGE BLVD");
  assert.equal(normalizeAddress("UTIL, 13125 - 93 AVENUE SW").key, "13125 93 AVE SW");
  assert.equal(normalizeAddress("ELEC, 15283 - 34 STREET NW").key, "15283 34 ST NW");
  assert.deepEqual(normalizeAddress("MBC - 8888 UNIVERSITY DR"), { key: "8888 UNIVERSITY DR", unit: "MBC", postal_code: null });
  assert.equal(normalizeAddress("9525 Mississauga Rd, Unit 1, Brampton, ON, L6X 0Z8").key, "9525 MISSISSAUGA RD");
});

test("brampton duplicate rows collapse deterministically", async () => {
  const [a] = await brampton.fetch(opts);
  const b = { ...a, description: "Zeta", raw: { OBJECTID: 1 }, parties: [{ name: "X Homes Inc", role: "developer" as const }] };
  const c = { ...a, description: "Alpha", raw: { OBJECTID: 2 }, issued_date: "2026-12-01", status: "issued" as const };
  const one = dedupeBrampton([b, c]);
  const two = dedupeBrampton([c, b]);
  assert.equal(one.length, 1);
  assert.deepEqual(one, two);
  assert.equal(one[0].description, "Alpha; Zeta");
  assert.equal(one[0].status, "issued");
  assert.equal(one[0].parties?.length, 1);
});
