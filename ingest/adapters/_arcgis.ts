// Generic ArcGIS REST (FeatureServer / MapServer layer) reader, shared by suburban adapters.
// Most GTA / Metro Vancouver municipalities publish permits this way rather than via CKAN or Socrata.
import { getJSON } from "./_shared";

export interface ArcgisFeature { attributes: Record<string, any>; geometry?: { x?: number; y?: number } | null }

export interface ArcgisQuery {
  where: string;
  orderBy?: string;
  limit: number;
  /** Server's maxRecordCount; pages are never larger than this. */
  pageSize?: number;
  returnGeometry?: boolean;
  outFields?: string;
}

/** Page through a layer's /query endpoint with resultOffset. Geometry comes back in WGS84 (outSR=4326). */
export async function arcgisQuery(layerUrl: string, q: ArcgisQuery): Promise<ArcgisFeature[]> {
  const pageSize = Math.min(q.pageSize ?? 1000, q.limit);
  const out: ArcgisFeature[] = [];
  for (let offset = 0; offset < q.limit; offset += pageSize) {
    const params = new URLSearchParams({
      where: q.where,
      outFields: q.outFields ?? "*",
      returnGeometry: String(q.returnGeometry ?? true),
      outSR: "4326",
      resultOffset: String(offset),
      resultRecordCount: String(Math.min(pageSize, q.limit - offset)),
      f: "json",
    });
    if (q.orderBy) params.set("orderByFields", q.orderBy);
    const j = await getJSON<any>(`${layerUrl}/query?${params}`, {}, 60_000);
    if (j.error) throw new Error(`arcgis ${j.error.code}: ${j.error.message} ${JSON.stringify(j.error.details ?? [])}`);
    const feats = (j.features ?? []) as ArcgisFeature[];
    out.push(...feats);
    if (!j.exceededTransferLimit && feats.length < pageSize) break;
    if (!feats.length) break;
  }
  return out;
}

/** SQL date literal accepted by ArcGIS Online and ArcGIS Server "standardized queries". */
export const arcDate = (iso: string) => `DATE '${iso}'`;

/** Epoch-millis (ArcGIS date field) → ISO yyyy-mm-dd. Municipal dates are midnight local, so UTC slicing is safe. */
export function epochToDate(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  // Toronto-area servers store local midnight (05:00 UTC); add 12h so a near-midnight UTC value never rolls back a day.
  return new Date(n + 12 * 3_600_000).toISOString().slice(0, 10);
}

/** "20261202" → "2026-12-02" */
export function ymdToDate(v: unknown): string | null {
  const s = String(v ?? "").trim();
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** First line of a multi-line "Org\nStreet\nCity" block. */
export const firstLine = (v: unknown) => (v ? String(v).split(/\r?\n/)[0].trim() : "");

/** Sign permits are noise for material suppliers. */
export const isSignPermit = (...parts: unknown[]) => /\bsigns?\b|class a-mobile|fascia|awning/i.test(parts.filter(Boolean).join(" "));

/** Point for a feature: the point itself, or the vertex-average centre of a polygon's outer ring (good enough for a map pin). */
export function featurePoint(g: any): { lat: number | null; lng: number | null } {
  if (!g) return { lat: null, lng: null };
  if (Number.isFinite(g.x) && Number.isFinite(g.y)) return { lat: g.y, lng: g.x };
  const ring: number[][] | undefined = g.rings?.[0];
  if (!ring?.length) return { lat: null, lng: null };
  const pts = ring.length > 1 && ring[0][0] === ring.at(-1)![0] && ring[0][1] === ring.at(-1)![1] ? ring.slice(0, -1) : ring;
  const lng = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const lat = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
}

/** "18-Mar-25" / "6-Apr-2025" → ISO date */
export function dmyToDate(v: unknown): string | null {
  const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{2}|\d{4})$/.exec(String(v ?? "").trim());
  if (!m) return null;
  const mo = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(m[2].toLowerCase());
  if (mo < 0) return null;
  const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  return `${y}-${String(mo + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}
