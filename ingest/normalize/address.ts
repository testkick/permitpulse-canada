// Canadian street-address normalizer.
// Goal: every spelling of the same building collapses to one key, e.g.
//   "Unit 4 - 123 Main Street West, Toronto ON M5V 1A1"  -> "123 MAIN ST W"
//   "4-123 MAIN ST W"                                     -> "123 MAIN ST W"
//   "1250, boul. René-Lévesque Ouest"                     -> "1250 BOUL RENE-LEVESQUE O"
// Units are dropped on purpose: a supplier sells to the building, and trade permits
// are often filed against a unit while the building permit is filed against the lot.

const STREET_TYPES: Record<string, string> = {
  STREET: "ST", STR: "ST", ST: "ST",
  AVENUE: "AVE", AV: "AVE", AVE: "AVE",
  ROAD: "RD", RD: "RD",
  BOULEVARD: "BLVD", BLVD: "BLVD", BOUL: "BOUL", BD: "BOUL",
  DRIVE: "DR", DR: "DR",
  CRESCENT: "CRES", CRES: "CRES", CR: "CRES",
  COURT: "CRT", CRT: "CRT", CT: "CRT",
  PLACE: "PL", PL: "PL",
  LANE: "LANE", LN: "LANE",
  TERRACE: "TERR", TERR: "TERR",
  PARKWAY: "PKY", PKWY: "PKY", PKY: "PKY",
  HIGHWAY: "HWY", HWY: "HWY",
  CIRCLE: "CIR", CIR: "CIR",
  SQUARE: "SQ", SQ: "SQ",
  TRAIL: "TRAIL", TR: "TRAIL",
  GATE: "GATE", WAY: "WAY", MEWS: "MEWS", GROVE: "GROVE", GDNS: "GDNS", GARDENS: "GDNS",
  HEIGHTS: "HTS", HTS: "HTS", POINT: "PT", PT: "PT", PARK: "PK", PK: "PK",
  // French (Montréal)
  RUE: "RUE", CHEMIN: "CH", CH: "CH", AVENUE_FR: "AV", COTE: "COTE", MONTEE: "MONTEE",
  PROMENADE: "PROM", PLACE_FR: "PL", RANG: "RANG", ALLEE: "ALLEE",
};

const DIRECTIONS: Record<string, string> = {
  NORTH: "N", SOUTH: "S", EAST: "E", WEST: "W", N: "N", S: "S", E: "E", W: "W",
  NORTHEAST: "NE", NORTHWEST: "NW", SOUTHEAST: "SE", SOUTHWEST: "SW",
  NE: "NE", NW: "NW", SE: "SE", SW: "SW",
  OUEST: "O", EST: "E", NORD: "N", SUD: "S", O: "O",
};

const POSTAL_RE = /\b([ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z])\s?(\d[ABCEGHJ-NPRSTV-Z]\d)\b/i;
const TRAILING_PLACE = /\s+(BC|AB|SK|MB|ON|QC|NB|NS|PE|NL|YT|NT|NU|ONTARIO|QUEBEC|ALBERTA|BRITISH COLUMBIA|CANADA|VANCOUVER|TORONTO|CALGARY|EDMONTON|MONTREAL|NORTH YORK|SCARBOROUGH|ETOBICOKE|EAST YORK|SURREY|MISSISSAUGA|BRAMPTON|BURNABY|VAUGHAN|WOODBRIDGE|MAPLE|CONCORD|KLEINBURG|THORNHILL|RICHMOND HILL|NEW WESTMINSTER|BURLINGTON|AJAX)$/;

export function stripAccents(s: string) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export function extractPostal(raw: string): string | null {
  const m = raw.match(POSTAL_RE);
  return m ? `${m[1]} ${m[2]}`.toUpperCase() : null;
}

export interface NormalizedAddress {
  key: string;          // building-level key used for dedupe
  unit: string | null;
  postal_code: string | null;
}

export function normalizeAddress(raw: string): NormalizedAddress {
  const postal = extractPostal(raw);
  let s = stripAccents(raw).toUpperCase();
  s = s.replace(POSTAL_RE, " ");

  // Drop everything after the first comma that follows the street part, except Montreal's "1250, rue X" form
  let unit: string | null = null;
  // "UNIT 4", "SUITE 200", "APT 3", "#12", "BUREAU 300", "LOCAL 5"
  s = s.replace(/\b(?:UNIT|SUITE|STE|APT|APARTMENT|BUREAU|LOCAL|LOGEMENT)\s*#?\s*([A-Z0-9-]+)/g, (_m, u) => {
    unit = unit ?? u;
    return " ";
  });
  s = s.replace(/#\s*([A-Z0-9-]+)/g, (_m, u) => { unit = unit ?? u; return " "; });

  s = s.replace(/^[\s,\-]+/, "");
  // Unit/position before the civic number: "G3, 18132 - 73 STREET NW", "REAR, 11540 - 80 STREET NW"
  // Edmonton also prefixes service-only locations: "UTIL, 13125 - 93 AVENUE SW", "MECH, …", "ELEC, …"
  s = s.replace(/^([A-Z]{0,6}\d{0,4}[A-Z]?|REAR|FRONT|BSMT|BASEMENT|UPPER|LOWER|MAIN)\s*,\s*(?=\d)/, (_m, u) => {
    unit = unit ?? u;
    return "";
  });
  // Lettered unit before the civic number: "A - 10095 179 ST" (Surrey), "MBC - 8888 UNIVERSITY DR" (Burnaby/SFU)
  s = s.replace(/^([A-Z]{1,4}\d{0,3})\s*-\s*(?=\d)/, (_m, u) => { unit = unit ?? u; return ""; });
  s = s.replace(/^(\d+[A-Z]?)\s*,\s*/, "$1 ");
  s = s.split(",")[0];
  // Province / city names only when trailing ("123 ONTARIO ST" and "45 YORK ST" are real streets)
  for (let i = 0; i < 3; i++) s = s.trim().replace(TRAILING_PLACE, "");

  // "4-123 MAIN" or "4 - 123 MAIN" (unit-civic) — but NOT Edmonton "4503 - 86 STREET" (civic - street number)
  s = s.trim().replace(/\s+/g, " ").replace(/^[\s-]+/, "");
  const unitCivic = s.match(/^([A-Z]?\d{1,5}[A-Z]?)\s*-\s*(\d{1,6}[A-Z]?)\s+(.*)$/);
  if (unitCivic) {
    const [, a, b, rest] = unitCivic;
    const restFirst = rest.split(" ")[0];
    const restIsStreetType = STREET_TYPES[restFirst] !== undefined;
    // "4503 - 86 STREET NW": rest starts with a street type → b is the street number, a is civic
    if (restIsStreetType) {
      s = `${a} ${b} ${rest}`;
    } else if (Number(a) < Number(b) && /^\d+$/.test(a) && /^\d+$/.test(b) && Number(b) - Number(a) <= 20 && a.length === b.length) {
      // "100-104 KING ST" → civic range, keep the first number
      s = `${a} ${rest}`;
    } else {
      unit = unit ?? a;
      s = `${b} ${rest}`;
    }
  }
  // Civic ranges with spaces "100 - 104 KING"
  s = s.replace(/^(\d+)\s*-\s*\d+\s+/, "$1 ");

  const tokens = s.replace(/[.'’]/g, "").replace(/[^A-Z0-9\- ]/g, " ").split(/\s+/).filter(Boolean);
  const out = tokens.map((t, i) => {
    if (i === 0) return t;
    if (DIRECTIONS[t] && (i === tokens.length - 1 || i === tokens.length - 2)) return DIRECTIONS[t];
    if (STREET_TYPES[t]) return STREET_TYPES[t];
    return t;
  });
  // Ordinals: "4TH" stays, "FOURTH" → "4TH" for the common ones
  const ORD: Record<string, string> = { FIRST: "1ST", SECOND: "2ND", THIRD: "3RD", FOURTH: "4TH", FIFTH: "5TH", SIXTH: "6TH" };
  const key = out.map((t) => ORD[t] ?? t).join(" ").trim();

  return { key, unit, postal_code: postal };
}
