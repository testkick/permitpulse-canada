// Shared bits for planning / development-application adapters.
// Applications stay relevant for months, so these look back further than the building-permit window;
// unchanged applications are skipped by the merge, so the wider window costs little after the first run.
export const PLANNING_MIN_LOOKBACK = Number(process.env.PLANNING_LOOKBACK_DAYS ?? 180);
export const planningLookback = (sinceDays: number) => Math.max(sinceDays, PLANNING_MIN_LOOKBACK);

/** Applications that ended without approval. */
export const DEAD_STATUS = /\b(cancel+ed|withdrawn|refused|closed|denied|abandoned|lapsed|expired|void|inactive)\b/i;

/** Applicants that are agents (planners, surveyors, permit expediters) rather than the developer. */
export const AGENT = /\b(planning|planners?|consult\w*|survey\w*|geomatics|permit\w*|expedit\w*|design|architect\w*|engineer\w*|associates|land use|urban solutions|drafting|b&a)\b/i;

/** Inverse transverse Mercator (GRS80) — Toronto publishes NAD83 / MTM zone 10 coordinates. */
export function mtmToLatLng(x: number, y: number, centralMeridian = -79.5): { lat: number; lng: number } | null {
  if (!Number.isFinite(x) || !Number.isFinite(y) || x === 0 || y === 0) return null;
  const a = 6378137, f = 1 / 298.257222101, k0 = 0.9999, FE = 304800;
  const e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const M = y / k0;
  const mu = M / (a * (1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const phi1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
    + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
  const C1 = ep2 * Math.cos(phi1) ** 2, T1 = Math.tan(phi1) ** 2;
  const N1 = a / Math.sqrt(1 - e2 * Math.sin(phi1) ** 2);
  const R1 = (a * (1 - e2)) / (1 - e2 * Math.sin(phi1) ** 2) ** 1.5;
  const D = (x - FE) / (N1 * k0);
  const lat = phi1 - (N1 * Math.tan(phi1) / R1) * (D ** 2 / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 ** 2 - 9 * ep2) * D ** 4 / 24
    + (61 + 90 * T1 + 298 * C1 + 45 * T1 ** 2 - 252 * ep2 - 3 * C1 ** 2) * D ** 6 / 720);
  const lng = (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 ** 2 + 8 * ep2 + 24 * T1 ** 2) * D ** 5 / 120) / Math.cos(phi1);
  const out = { lat: (lat * 180) / Math.PI, lng: centralMeridian + (lng * 180) / Math.PI };
  return { lat: Math.round(out.lat * 1e6) / 1e6, lng: Math.round(out.lng * 1e6) / 1e6 };
}
