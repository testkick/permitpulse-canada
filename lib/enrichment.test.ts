import { test } from "node:test";
import assert from "node:assert/strict";
import { companyKey, formatPhone, inboxRank, nameSimilarity, parseCompanyPage, rankContacts, robotsAllows, titleRank, type Contact } from "./enrichment";

test("companyKey collapses suffixes and abbreviations", () => {
  assert.equal(companyKey("ABC Elec. Ltd."), companyKey("ABC Electrical Inc"));
  assert.equal(companyKey("Chinook Electric Ltd."), "chinook electric");
  assert.equal(companyKey("Marc Boutin Architectural Collaborative (The)"), "marc boutin architectural collaborative");
  assert.equal(companyKey("Smith Bros. Mech. Corp"), "smith brothers mechanical");
  assert.equal(companyKey("Tony Osborn DBA: Re-Studio Architecture Inc."), "tony osborn");
  assert.equal(companyKey("Constructions Mont-Royal Ltée"), "constructions mont royal");
});

test("name similarity for picking the right Places result", () => {
  assert.equal(nameSimilarity("Bow River Builders Inc.", "Bow River Builders"), 1);
  assert.ok(nameSimilarity("Bow River Builders Inc.", "Bow Valley Plumbing") < 0.6);
});

test("title priority by role", () => {
  assert.equal(titleRank("Senior Estimator", "general_contractor"), 0);
  assert.equal(titleRank("Co-Founder & CEO", "general_contractor"), 2); // counts as Owner
  assert.equal(titleRank("Marketing Coordinator", "general_contractor"), Infinity);
  assert.equal(titleRank("Principal Architect", "architect"), 0);
});

const P = (full_name: string, title: string, email: string, verified = false): Contact =>
  ({ full_name, title, email, phone: null, linkedin_url: null, email_verified: verified, source: "hunter", kind: "person" });
const I = (email: string): Contact => ({ full_name: null, title: null, email, phone: null, linkedin_url: null, email_verified: false, source: "website", kind: "inbox" });

test("rankContacts keeps 3 best people and 2 best inboxes, deduped", () => {
  const out = rankContacts([
    P("A", "Marketing", "a@x.com"), P("B", "Project Manager", "b@x.com"), P("C", "Estimator", "c@x.com", true),
    P("D", "President", "d@x.com"), P("E", "Estimator", "c@x.com"),
    I("info@x.com"), I("estimating@x.com"), I("careers@x.com"), I("sales@x.com"),
  ], "general_contractor");
  assert.deepEqual(out.map((c) => c.email), ["c@x.com", "b@x.com", "d@x.com", "estimating@x.com", "sales@x.com"]);
  // nobody with a matching title: keep the one best person rather than none
  assert.deepEqual(rankContacts([P("A", "Marketing", "a@x.com"), P("Z", "Receptionist", "z@x.com", true)], "general_contractor").map((c) => c.email), ["z@x.com"]);
  assert.ok(inboxRank("estimating@x.com") < inboxRank("info@x.com"));
});

test("website parsing: on-domain emails, phones, LinkedIn, contact links", () => {
  const html = `<html><body>
    <a href="/contact-us">Contact</a> <a href="https://other.com/contact">x</a> <a href="/about/team">Team</a>
    <a href="mailto:Estimating@BowRiverBuilders.ca?subject=Bid">Bids</a> info@bowriverbuilders.ca
    someone@gmail.com noreply@bowriverbuilders.ca logo@2x.png
    <a href="tel:+1-403-555-0193">Call</a> Office: (403) 555.0120
    <a href="https://www.linkedin.com/company/bow-river-builders/">LinkedIn</a>
    <script>var x = "tracking@bowriverbuilders.ca";</script>
  </body></html>`;
  const r = parseCompanyPage(html, "bowriverbuilders.ca", "https://bowriverbuilders.ca/");
  assert.deepEqual(r.emails.sort(), ["estimating@bowriverbuilders.ca", "info@bowriverbuilders.ca"]);
  assert.deepEqual(r.phones.sort(), ["(403) 555-0120", "(403) 555-0193"]);
  assert.equal(r.linkedin, "https://www.linkedin.com/company/bow-river-builders");
  assert.deepEqual(r.links.sort(), ["https://bowriverbuilders.ca/about/team", "https://bowriverbuilders.ca/contact-us"]);
});

test("robots.txt and phone formatting", () => {
  const robots = "User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nDisallow: /private\n";
  assert.ok(robotsAllows(robots, "/contact"));
  assert.ok(!robotsAllows(robots, "/private/team"));
  assert.equal(formatPhone("+1 604.555.0145"), "(604) 555-0145");
  assert.equal(formatPhone("555-0145"), null);
});
