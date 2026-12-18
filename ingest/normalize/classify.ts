// Scale / work-type / trade classification + stakeholder extraction.
// LLM path (structured tool output) when ANTHROPIC_API_KEY is set, deterministic rules otherwise.
// The rules path is also the guardrail: the LLM result is sanity-checked against hard numbers
// (units, storeys, floor area) so a hallucinated "single_family" on a 40-storey tower can't stick.
import type { Classification, PermitCategory, RawPermit, ScaleCategory, StakeholderRole, WorkType } from "../types";

const has = (s: string, re: RegExp) => re.test(s);

export function rulesPermitCategory(p: RawPermit): PermitCategory {
  if (p.category) return p.category;
  const t = `${p.work_type_hint ?? ""} ${p.description ?? ""}`.toLowerCase();
  if (has(t, /\bdemoli/)) return "demolition";
  if (has(t, /\belectric|\bwiring\b|\bpanel upgrade/)) return "electrical";
  if (has(t, /\bplumb|\bdrain|\bwater service|\bsanitary/)) return "plumbing";
  if (has(t, /\bmechanical|\bhvac\b|\bfurnace|\bheat pump|\bsprinkler|\bventilation/)) return "mechanical";
  return "building";
}

export function rulesWorkType(p: RawPermit, cat: PermitCategory): WorkType {
  const hint = (p.work_type_hint ?? "").toLowerCase();
  const desc = (p.description ?? "").toLowerCase();
  const t = `${hint} ${desc}`;
  if (cat === "demolition" || (has(t, /\bdemoli/) && !has(t, /\bnew\b|\bconstruct/))) return "demolition";
  // Source work-class fields are more reliable than prose: Vancouver "New Building", Calgary "New",
  // Toronto "New Houses", Montreal "Construction", Edmonton "(01) New".
  if (/^(new|construction)\b|new building|new houses|\(01\) new/.test(hint)) return "new_construction";
  // Vancouver files most alterations as "Addition / Alteration", so only trust "addition" from prose or a bare hint
  if (has(desc, /\baddition\b|\bextension\b|\bagrandissement/) || /^addition( to building)?$/.test(hint) || /addition to building/.test(hint)) return "addition";
  if (has(t, /\bnew (building|construction|house|dwelling|home|tower)|\bconstruct (a|an)? ?new|\berect\b|\bnouvelle construction|\bconstruction neuve|^new\b|\bnew\s+\d+[- ]stor/)) return "new_construction";
  return "renovation";
}

const BIG_KEYWORDS = /\b(tower|high[- ]rise|office|commercial|retail|hospital|school|institutional|warehouse|industrial|hotel|mixed[- ]use|podium|tenant improvement|condominium tower|campus|arena|data centre|bureaux?|commerce|commercial)\b/;
const MULTI_KEYWORDS = /\b(townhouse|townhome|row ?house|duplex|triplex|fourplex|multiplex|multiple dwelling|multi[- ]family|apartment|stacked town|walk[- ]up|condo|rental building|plex|logements)\b/;
const SINGLE_KEYWORDS = /\b(single[- ]family|single detached|detached|sfd|one[- ]family|house|laneway|secondary suite|garden suite|basement suite|garage|unifamiliale)\b/;

export function rulesScale(p: RawPermit, storeys: number | null, units: number | null): ScaleCategory {
  const t = `${p.building_type_hint ?? ""} ${p.description ?? ""}`.toLowerCase();
  const area = p.floor_area_sqm ?? 0;
  const value = p.declared_value_cad ?? 0;
  if ((storeys ?? 0) >= 5 || (units ?? 0) >= 50 || area >= 5000 || value >= 20_000_000) return "big_building";
  if (has(t, BIG_KEYWORDS) && !has(t, SINGLE_KEYWORDS)) return "big_building";
  // Ontario Building Code major-occupancy groups (Brampton): A assembly, B care, D business, E mercantile, F industrial
  if (/^[abdef]\d?\s*:/i.test((p.building_type_hint ?? "").trim())) return "big_building";
  if ((units ?? 0) >= 3 || has(t, MULTI_KEYWORDS)) return "multi_family";
  if (has(t, SINGLE_KEYWORDS) || (units ?? 0) <= 2) return "single_family";
  return value >= 3_000_000 ? "multi_family" : "single_family";
}

function parseStoreys(text: string): number | null {
  const m = text.match(/(\d{1,3})[- ]?(?:storey|story|stories|storeys|étages?|etages?)/i);
  return m ? Number(m[1]) : null;
}
function parseUnits(text: string): number | null {
  const m = text.match(/(\d{1,4})[- ]?(?:dwelling )?(?:units?|suites?|logements?|apartments?)\b/i);
  return m ? Number(m[1]) : null;
}

const COMPANY_SUFFIX = /\b(inc|ltd|ltée|ltee|corp|corporation|limited|llp|group|co)\b\.?/i;
export function roleFromName(name: string, cat: PermitCategory): StakeholderRole | null {
  const n = name.toLowerCase();
  if (/architect/.test(n)) return "architect";
  if (/\bglass\b|\bglazing|\bwindows?\b|\bvitrerie|\bfen[eê]tres?/.test(n)) return "glazing_sub";
  if (/\bfloor(ing|s)?\b|\btiles?\b|\bcarpet|\bhardwood|\bterrazzo|\bcouvre[- ]plancher|\bc[ée]ramique/.test(n)) return "flooring_sub";
  if (/\bmillwork|\bcabinet|\bjoinery|\b[ée]b[ée]nisterie|\bdoors?\b|\bportes?\b/.test(n)) return "millwork_sub";
  if (/\belectric|\bélectri/.test(n)) return "sub_electrical";
  if (/\bplumb|\bplomberie/.test(n)) return "sub_plumbing";
  if (/\bmechanical|\bhvac|\bheating|\bair\b|\bclimat/.test(n)) return "sub_mechanical";
  if (/\bdesign|\binteriors?\b/.test(n)) return "designer";
  if (/\bconstruction|\bbuilders?\b|\bcontracting|\bhomes\b|\bdevelopments?\b|\bgeneral contractor/.test(n)) return "general_contractor";
  if (cat === "electrical") return "sub_electrical";
  if (cat === "plumbing") return "sub_plumbing";
  if (cat === "mechanical") return "sub_mechanical";
  return null;
}

const LABELLED: [RegExp, StakeholderRole][] = [
  [/architect(?:e|ure)?s?\s*[:\-–]\s*([^;.\n]+)/i, "architect"],
  [/designer\s*[:\-–]\s*([^;.\n]+)/i, "designer"],
  [/(?:general contractor|\bgc|builder|entrepreneur g[ée]n[ée]ral|(?<!electrical |plumbing |mechanical |hvac )contractor)\s*[:\-–]\s*([^;.\n]+)/i, "general_contractor"],
  [/(?:electrical contractor|electrician)\s*[:\-–]\s*([^;.\n]+)/i, "sub_electrical"],
  [/(?:plumbing contractor|plumber)\s*[:\-–]\s*([^;.\n]+)/i, "sub_plumbing"],
  [/(?:mechanical contractor|hvac contractor)\s*[:\-–]\s*([^;.\n]+)/i, "sub_mechanical"],
  [/owner\s*[:\-–]\s*([^;.\n]+)/i, "owner"],
];

export function rulesStakeholders(p: RawPermit, cat: PermitCategory) {
  const out: { name: string; role: StakeholderRole }[] = [];
  const d = p.description ?? "";
  for (const [re, role] of LABELLED) {
    const m = d.match(re);
    if (m) out.push({ name: m[1].trim(), role });
  }
  // "... designed by Foo Architects Inc." / "by Bar Construction Ltd"
  for (const m of d.matchAll(/\bby\s+([A-Z][\w&'.-]*(?:\s+[A-Z&][\w&'.-]*){0,5})/g)) {
    const name = m[1].trim();
    const role = roleFromName(name, cat);
    if (role && !out.some((o) => o.name === name)) out.push({ name, role });
  }
  return out;
}

export function classifyWithRules(p: RawPermit): Classification {
  const text = `${p.building_type_hint ?? ""} ${p.description ?? ""}`;
  const storeys = p.storeys ?? parseStoreys(text);
  const units = p.dwelling_units ?? parseUnits(text);
  const permit_category = rulesPermitCategory(p);
  return {
    scale_category: rulesScale(p, storeys, units),
    work_type: rulesWorkType(p, permit_category),
    permit_category,
    storeys, dwelling_units: units,
    stakeholders: rulesStakeholders(p, permit_category),
    source: "rules",
  };
}

// ---------- LLM path ----------

const SYSTEM = `You classify Canadian municipal building permits for a building-materials sales tool.
Return ONLY via the record_classification tool.

scale_category:
- single_family: detached house, semi, laneway/garden/secondary suite, garage, 1-2 dwellings.
- multi_family: 3-49 dwellings, townhouses, row houses, plexes, low/mid-rise apartments under 5 storeys.
- big_building: 5+ storeys, 50+ units, or any commercial/institutional/industrial/mixed-use building of meaningful size.
work_type: new_construction | renovation | addition | demolition.
permit_category: building | electrical | plumbing | mechanical | demolition.
stakeholders: only companies/people explicitly named in the text. Never invent names. Roles:
owner, architect, designer, general_contractor, sub_electrical, sub_mechanical, sub_plumbing,
glazing_sub (windows/glass), flooring_sub (flooring/tile), millwork_sub (millwork/cabinets/interior doors), procurement_manager.
The text may be English or French.`;

const TOOL = {
  name: "record_classification",
  description: "Record the structured classification of one permit.",
  input_schema: {
    type: "object",
    properties: {
      scale_category: { type: "string", enum: ["single_family", "multi_family", "big_building"] },
      work_type: { type: "string", enum: ["new_construction", "renovation", "addition", "demolition"] },
      permit_category: { type: "string", enum: ["building", "electrical", "plumbing", "mechanical", "demolition"] },
      storeys: { type: ["integer", "null"] },
      dwelling_units: { type: ["integer", "null"] },
      stakeholders: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string", description: "Company name, or person name if no company" },
            contact_name: { type: ["string", "null"] },
            role: { type: "string", enum: ["owner", "architect", "designer", "general_contractor", "sub_electrical", "sub_mechanical", "sub_plumbing", "glazing_sub", "flooring_sub", "millwork_sub", "procurement_manager"] },
          },
          required: ["name", "role"],
        },
      },
    },
    required: ["scale_category", "work_type", "permit_category", "stakeholders"],
  },
};

async function classifyWithLLM(p: RawPermit): Promise<Classification> {
  const body = {
    model: process.env.ANTHROPIC_MODEL ?? "claude-haiku-5-5",
    max_tokens: 600,
    system: SYSTEM,
    tools: [TOOL],
    tool_choice: { type: "tool", name: TOOL.name },
    messages: [{
      role: "user",
      content: JSON.stringify({
        city: p.city, address: p.raw_address, work_type_hint: p.work_type_hint,
        building_type_hint: p.building_type_hint, description: p.description,
        declared_value_cad: p.declared_value_cad, dwelling_units: p.dwelling_units,
        floor_area_sqm: p.floor_area_sqm, storeys: p.storeys,
        labelled_parties: p.parties?.map((x) => ({ name: x.name, role: x.role ?? null })),
      }),
    }],
  };
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY!, "anthropic-version": "2023-06-01" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`anthropic ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as any;
  const out = j.content?.find((c: any) => c.type === "tool_use")?.input;
  if (!out) throw new Error("no tool_use in response");
  return { ...out, stakeholders: out.stakeholders ?? [], source: "llm" };
}

/** Hard numbers beat the model. */
function guard(c: Classification, p: RawPermit): Classification {
  const storeys = p.storeys ?? c.storeys ?? null;
  const units = p.dwelling_units ?? c.dwelling_units ?? null;
  let scale = c.scale_category;
  if ((storeys ?? 0) >= 5 || (units ?? 0) >= 50 || (p.floor_area_sqm ?? 0) >= 5000) scale = "big_building";
  else if (scale === "single_family" && (units ?? 0) >= 3) scale = "multi_family";
  if (p.category) c.permit_category = p.category;
  return { ...c, scale_category: scale, storeys, dwelling_units: units };
}

export async function classify(p: RawPermit, opts: { allowLLM: boolean }): Promise<Classification> {
  const rules = classifyWithRules(p);
  const useLLM = opts.allowLLM && !!process.env.ANTHROPIC_API_KEY && (p.description?.length ?? 0) > 15;
  if (!useLLM) return rules;
  try {
    return guard(await classifyWithLLM(p), p);
  } catch (e) {
    console.warn(`[classify] LLM failed for ${p.source}/${p.permit_number}, using rules: ${(e as Error).message}`);
    return rules;
  }
}
