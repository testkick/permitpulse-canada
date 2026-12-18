export function money(v: number | null | undefined) {
  if (v == null || v === 0) return "—";
  if (v >= 1e9) return `$${(v / 1e9).toFixed(1)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M`;
  if (v >= 1e3) return `$${Math.round(v / 1e3)}K`;
  return `$${Math.round(v)}`;
}
export function moneyFull(v: number | null | undefined) {
  return v == null ? "—" : new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 }).format(v);
}
export function ago(days: number) {
  if (days <= 0) return "today";
  if (days === 1) return "1 day ago";
  return `${days} days ago`;
}
export function titleAddress(a: string) {
  // "455 KING ST W" -> "455 King St W" ; keeps single-letter directions and ordinals tidy.
  // Planning sites without a civic number are keyed "STREET · SITE lat,lng" — show only the street.
  return a.replace(/\s·\sSITE\s.*$/, "").toLowerCase().replace(/\b([a-z])([a-z]*)/g, (_m, f, r) => f.toUpperCase() + r)
    .replace(/\b(Ne|Nw|Se|Sw)\b/g, (m) => m.toUpperCase()).replace(/\b(\d+)(St|Nd|Rd|Th)\b/g, (_m, n, s) => n + s.toLowerCase());
}
export function fmtDate(d: string | null) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
}
