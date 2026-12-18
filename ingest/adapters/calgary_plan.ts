// City of Calgary planning applications (Socrata):
//  - Land Use Redesignation / Outline Plan / Road Closure applications (33vi-ew4s)
//  - Development Permits (6933-unw5) — also used by enrich/calgary-dp.ts to name applicants on existing projects
// Both come months before the building permit.
import type { CityAdapter, RawParty, RawPermit } from "../types";
import { getJSON, isoDaysAgo, loadFixture, num, socrataHeaders, toDate } from "./_shared";
import { AGENT, DEAD_STATUS, planningLookback } from "./_planning";
import { looksLikeCompany } from "../enrich/link";
import { dpRole } from "../enrich/calgary-dp";

function applicantParty(applicant: unknown): RawParty[] {
  const a = String(applicant ?? "").trim();
  if (!a || /non business/i.test(a) || !looksLikeCompany(a) || AGENT.test(a)) return [];
  return [{ name: a, role: dpRole(a) }];
}

const status = (s: string): RawPermit["status"] => (/submitted|received|intake/i.test(s) ? "applied" : "in_review");

export function mapCalgaryLoc(r: any): RawPermit {
  return {
    source: "calgary_loc",
    permit_number: String(r.permitnum),
    city: "Calgary",
    raw_address: String(r.address ?? "").split(/\s*;\s*/)[0],
    lat: num(r.latitude), lng: num(r.longitude),
    category: "planning",
    status: status(String(r.statuscurrent ?? "")),
    work_type_hint: "Land use amendment application",
    description: [`Land use application (${r.statuscurrent ?? "status unknown"})`, r.description,
      r.fromlud || r.proposedlud ? `${r.fromlud ?? "?"} → ${r.proposedlud ?? "?"}` : null].filter(Boolean).join(": "),
    applied_date: toDate(r.applieddate),
    source_url: `https://data.calgary.ca/resource/33vi-ew4s.json?permitnum=${encodeURIComponent(r.permitnum)}`,
    parties: applicantParty(r.applicant),
    raw: r,
  };
}

export function mapCalgaryDp(r: any): RawPermit {
  return {
    source: "calgary_dp",
    permit_number: String(r.permitnum),
    city: "Calgary",
    raw_address: String(r.address ?? "").split(/\s*;\s*/)[0],
    lat: num(r.latitude), lng: num(r.longitude),
    category: "planning",
    status: status(String(r.statuscurrent ?? "")),
    work_type_hint: "Development permit application",
    building_type_hint: r.category ?? null,
    description: [`Development permit (${r.statuscurrent ?? "status unknown"})`, r.description].filter(Boolean).join(": "),
    applied_date: toDate(r.applieddate),
    source_url: `https://data.calgary.ca/resource/6933-unw5.json?permitnum=${encodeURIComponent(r.permitnum)}`,
    parties: applicantParty(r.applicant),
    raw: r,
  };
}

async function socrata(url: string, where: string, order: string, limit: number) {
  return getJSON<any[]>(`${url}?$where=${encodeURIComponent(where)}&$order=${encodeURIComponent(order)}&$limit=${limit}`, { headers: socrataHeaders() });
}

export const calgaryLoc: CityAdapter = {
  id: "calgary_loc",
  city: "Calgary",
  async fetch({ mode, sinceDays, limit }) {
    if (mode === "mock") return loadFixture("calgary_loc").map(mapCalgaryLoc);
    const rows = await socrata("https://data.calgary.ca/resource/33vi-ew4s.json",
      `applieddate >= '${isoDaysAgo(planningLookback(sinceDays))}'`, "applieddate DESC", limit);
    return rows.filter((r) => r.address && !DEAD_STATUS.test(String(r.statuscurrent ?? ""))).map(mapCalgaryLoc);
  },
};

// Signs, home businesses and simple change-of-use permits don't involve construction
const DP_SKIP = /\b(sign|home occupation|home based business|temporary|special function|tent)\b/i;

export const calgaryDp: CityAdapter = {
  id: "calgary_dp",
  city: "Calgary",
  async fetch({ mode, sinceDays, limit }) {
    if (mode === "mock") return loadFixture("calgary_dp").map(mapCalgaryDp);
    const rows = await socrata("https://data.calgary.ca/resource/6933-unw5.json",
      `applieddate >= '${isoDaysAgo(planningLookback(sinceDays))}'`, "applieddate DESC", limit * 2);
    return rows
      .filter((r) => r.address && !DEAD_STATUS.test(String(r.statuscurrent ?? "")) && !DP_SKIP.test(`${r.description ?? ""} ${r.category ?? ""}`))
      .slice(0, limit)
      .map(mapCalgaryDp);
  },
};
