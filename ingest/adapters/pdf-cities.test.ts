import test from "node:test";
import assert from "node:assert/strict";
import { burnaby, parseBurnabyIndex, parseBurnabyItems } from "./burnaby";
import { vaughan, parseReportList, parseVaughanIndex, parseVaughanItems } from "./vaughan";
import { loadPdfFixture, parseItemDump } from "../pdf/extract";
import { normalizeAddress } from "../normalize/address";

const opts = { mode: "mock" as const, sinceDays: 14, limit: 100 };

test("burnaby: parses every permit block on the report", () => {
  const { date, records } = parseBurnabyItems(loadPdfFixture("burnaby"));
  assert.equal(date, "2026-12-04");
  assert.equal(records.length, 6);
  const master = records.find((r) => r.permit_number === "BLD26-00862")!;
  assert.equal(master.site_address, "6910 WILLINGDON AVE");
  assert.equal(master.category, "Residential");
  assert.equal(master.change, "New");
  assert.equal(master.value, 2264300);
  assert.deepEqual(master.contractors, ["JIA XING CONSTRUCTION LTD"]);
  assert.match(master.description, /MASTER BUILDING PERMIT/);
});

test("burnaby: mapping — signs dropped, sub-permits merge onto the master's building, units from description", async () => {
  const rows = await burnaby.fetch(opts);
  assert.equal(rows.length, 5); // the fascia-sign permit is filtered out
  assert.ok(!rows.some((r) => r.permit_number === "BLD26-01494"));
  const master = rows.find((r) => r.permit_number === "BLD26-00862")!;
  assert.equal(master.issued_date, "2026-12-04");
  assert.equal(master.dwelling_units, 4);
  assert.equal(master.declared_value_cad, 2264300);
  assert.deepEqual(master.parties, [{ name: "JIA XING CONSTRUCTION LTD", role: "general_contractor" }]); // person applicant not stored
  const sub = rows.find((r) => r.permit_number === "BLD26-01179")!;
  assert.equal(sub.declared_value_cad, null);
  assert.equal(normalizeAddress(sub.raw_address).key, normalizeAddress(master.raw_address).key);
  assert.equal(normalizeAddress("NE20 - 3700 WILLINGDON AVE").key, "3700 WILLINGDON AVE");
});

test("burnaby index links", () => {
  const html = `<a href="https://www.burnaby.ca/sites/default/files/acquiadam/2026-11/October-30-2026.pdf">x</a>
    <a href="/sites/default/files/acquiadam/2026-12/December-4-2026.pdf">December-4-2026.pdf</a>
    <a href="/sites/default/files/acquiadam/2026-12/Tabulation-Report.pdf">t</a>`;
  assert.deepEqual(parseBurnabyIndex(html), [
    { url: "https://www.burnaby.ca/sites/default/files/acquiadam/2026-12/December-4-2026.pdf", date: "2026-12-04" },
    { url: "https://www.burnaby.ca/sites/default/files/acquiadam/2026-11/October-30-2026.pdf", date: "2026-10-30" },
  ]);
});

test("vaughan: parses table rows, owner, address, description", () => {
  const recs = parseVaughanItems(loadPdfFixture("vaughan"));
  assert.equal(recs.length, 16);
  const r = recs.find((x) => x.permit_number === "26 125889 000 00-C")!;
  assert.equal(r.issued, "2026-11-02");
  assert.equal(r.building_type, "Warehouse Use Unit");
  assert.equal(r.work_type, "Interior Unit Alteration");
  assert.equal(r.value, 364019.8);
  assert.equal(r.area_sqm, 260.2);
  assert.equal(r.owner, "CF VAUGHAN PORTFOLIO INC.");
  assert.equal(r.address, "20 Staffern Dr");
  assert.equal(r.postal_code, "L4K 2X2");
  assert.equal(r.unit, "7");
  assert.equal(r.description, "Interior Reno to Package/Processing Facility");
  // first record on page 2 (no letterhead above it)
  const p2 = recs.find((x) => x.permit_number === "26 118924 000 00-C")!;
  assert.equal(p2.owner, "9375-7227 QUEBEC INC");
  assert.equal(p2.work_type, "Addition");
});

test("vaughan: mapping — signs dropped, person owners not stored, plumbing categorised", async () => {
  const rows = await vaughan.fetch(opts);
  assert.equal(rows.length, 15);
  assert.ok(!rows.some((r) => /Sign/.test(r.building_type_hint ?? "")));
  const panera = rows.find((r) => r.permit_number === "26 119369 000 00-C")!;
  assert.equal(panera.raw_address, "1 Promenade Crcl");
  assert.deepEqual(panera.parties, [{ name: "FMI Atlantic Inc/FMI Better Bread Company Inc.", role: "owner" }]);
  const house = rows.find((r) => r.permit_number === "26 135660 000 00-A")!;
  assert.deepEqual(house.parties, []);
  assert.equal(rows.find((r) => r.permit_number === "26 131919 000 00-PL")!.category, "plumbing");
});

test("vaughan index links", () => {
  const html = `<p><a href="/media/351726/download?inline">October 2026</a></p><p><a href="/media/353231/download?inline"><span>November 2026</span></a></p>`;
  assert.deepEqual(parseVaughanIndex(html).map((r) => r.month), ["2026-11", "2026-10"]);
  assert.equal(parseVaughanIndex(html)[0].url, "https://www.vaughan.ca/media/353231/download?inline");
});

test("item dump round-trip keeps pipes in text", () => {
  assert.equal(parseItemDump("1|10|20|5|A | B")[0].str, "A | B");
});

test("vaughan report list env var", () => {
  assert.deepEqual(parseReportList("2026-10=https://www.vaughan.ca/media/351726/download?inline 2026-11=https://www.vaughan.ca/media/353231/download?inline junk"), [
    { month: "2026-11", url: "https://www.vaughan.ca/media/353231/download?inline" },
    { month: "2026-10", url: "https://www.vaughan.ca/media/351726/download?inline" },
  ]);
});
