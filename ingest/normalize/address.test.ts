import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeAddress } from "./address";

const same = (a: string, b: string) => assert.equal(normalizeAddress(a).key, normalizeAddress(b).key, `${a} vs ${b}`);

test("street type + direction variants collapse", () => {
  same("123 Main Street West, Toronto, ON M5V 1A1", "123 MAIN ST W");
  same("88 Queen's Quay East", "88 QUEENS QUAY E");
});

test("units are stripped (building-level key)", () => {
  same("Unit 4 - 123 Main St W", "123 Main Street West");
  same("4-123 MAIN ST W", "123 Main St W");
  same("Suite 200, 500 Burrard Street", "500 BURRARD ST");
  same("#1203 1050 Smithe St", "1050 Smithe Street");
  assert.equal(normalizeAddress("4-123 MAIN ST W").unit, "4");
});

test("Edmonton civic - street number form is not treated as a unit", () => {
  assert.equal(normalizeAddress("4503 - 86 STREET NW").key, "4503 86 ST NW");
});

test("Calgary avenue abbreviations", () => {
  same("1210 4 AV SW", "1210 4 Avenue Southwest");
});

test("Montreal French forms and accents", () => {
  same("1250, boul. René-Lévesque Ouest", "1250 BOUL RENE-LEVESQUE O");
  same("4500 rue Saint-Denis, Montréal QC", "4500 RUE SAINT-DENIS");
});

test("civic ranges keep the first number", () => {
  same("100-104 King St W", "100 King Street West");
});

test("postal code extraction", () => {
  assert.equal(normalizeAddress("123 Main St W, Toronto ON m5v1a1").postal_code, "M5V 1A1");
});

test("province/city names inside a street name survive", () => {
  assert.equal(normalizeAddress("3100 rue Ontario Est").key, "3100 RUE ONTARIO E");
  assert.equal(normalizeAddress("45 York St, Toronto ON").key, "45 YORK ST");
});

test("Edmonton unit-before-comma forms", () => {
  assert.equal(normalizeAddress("G3, 18132 - 73 STREET NW").key, "18132 73 ST NW");
  assert.equal(normalizeAddress("REAR, 11540 - 80 STREET NW").key, "11540 80 ST NW");
  assert.equal(normalizeAddress("G3, 18132 - 73 STREET NW").unit, "G3");
  // Montreal "civic, street" form must be untouched
  assert.equal(normalizeAddress("1450, rue Peel").key, "1450 RUE PEEL");
});
