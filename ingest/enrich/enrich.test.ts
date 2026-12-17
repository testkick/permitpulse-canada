import { test } from "node:test";
import assert from "node:assert/strict";
import { extractJson, looksLikePerson, validateFindings } from "./web";
import { looksLikeCompany } from "./link";
import { dpRole } from "./calgary-dp";

test("companies vs people", () => {
  assert.ok(looksLikeCompany("Bow River Builders Inc."));
  assert.ok(looksLikeCompany("1560467 BC LTD"));
  assert.ok(looksLikeCompany("Marc Boutin Architectural Collaborative"));
  assert.ok(!looksLikeCompany("Anastasiia Nikolaieva"));
  assert.ok(!looksLikeCompany("John Smith"));
});

test("Calgary DP applicant roles", () => {
  assert.equal(dpRole("MARC BOUTIN ARCHITECTURAL COLLABORATIVE (THE)"), "architect");
  assert.equal(dpRole("Truman Developments Ltd"), "developer");
  assert.equal(dpRole("SE7EN DEZIGN Inc"), "developer"); // unknown business -> developer/applicant
  assert.equal(dpRole("Sterling Homes Ltd"), "general_contractor");
});

const urls = new Set(["https://www.vancouverisawesome.com/real-estate/850-w-13th-tower", "https://marcon.ca/projects/w13"]);
const answer = (stakeholders: unknown[]) => JSON.stringify({ stakeholders, notes: "x" });

test("keeps cited companies, drops uncited, people, bad roles, low confidence", () => {
  const { kept, dropped } = validateFindings(
    "Here's what I found:\n" + answer([
      { name: "Marcon Developments Ltd", role: "developer", website: "https://marcon.ca/", source_url: "https://marcon.ca/projects/w13", evidence: "Marcon's 850 W 13th...", confidence: "high" },
      { name: "IBI Group Architects", role: "architect", source_url: "https://www.vancouverisawesome.com/other-page", evidence: "designed by IBI", confidence: "medium" },
      { name: "Fake Builders Inc", role: "general_contractor", source_url: "https://made-up.example/page", confidence: "high" },
      { name: "Jane Doe", role: "owner", source_url: "https://marcon.ca/projects/w13", confidence: "high" },
      { name: "Some Glazing Co", role: "glazing_sub", source_url: "https://marcon.ca/projects/w13", confidence: "high" },
      { name: "Maybe Construction Ltd", role: "general_contractor", source_url: "https://marcon.ca/projects/w13", confidence: "low" },
    ]),
    urls,
  );
  assert.deepEqual(kept.map((k) => k.name), ["Marcon Developments Ltd", "IBI Group Architects"]); // same-host citation accepted
  assert.equal(kept[0].website, "marcon.ca");
  assert.equal(dropped.length, 4);
  assert.ok(dropped.some((d) => d.startsWith("Fake Builders Inc: source not in search results")));
});

test("unparseable or empty answers keep nothing", () => {
  assert.deepEqual(validateFindings("I couldn't find anything reliable.", urls).kept, []);
  assert.deepEqual(validateFindings(answer([]), urls).kept, []);
});

test("answers split across citation blocks or wrapped in prose still parse", () => {
  const json = answer([{ name: "Cologix", role: "developer", source_url: "https://marcon.ca/projects/w13", evidence: "Cologix VAN3 data centre", confidence: "high" }]);
  assert.ok(extractJson("Based on my research:\n```json\n" + json + "\n```\nLet me know."));
  const { kept } = validateFindings("Here you go " + json, urls);
  assert.deepEqual(kept.map((k) => k.name), ["Cologix"]); // one-word brand is fine
});

test("person detection", () => {
  assert.ok(looksLikePerson("Jane Doe"));
  assert.ok(looksLikePerson("Mary-Ann O'Brien"));
  assert.ok(!looksLikePerson("Cologix"));
  assert.ok(!looksLikePerson("Bosa Properties"));
  assert.ok(!looksLikePerson("Westbank Corp"));
});

test("two-word firm with a website is kept; without one it's treated as a person", () => {
  const mk = (website: string | null) => answer([{ name: "Bentall Kennedy", role: "owner", website, source_url: "https://marcon.ca/projects/w13", evidence: "owned by Bentall Kennedy", confidence: "high" }]);
  assert.equal(validateFindings(mk("bentallgreenoak.com"), urls).kept.length, 1);
  assert.equal(validateFindings(mk(null), urls).kept.length, 0);
});
