// Geocoder with a Postgres cache. Only called for permits whose source has no coordinates
// (Toronto's active-permits feed). Every query is cached forever, so a re-ingest costs nothing.
import type { PoolClient } from "pg";

export interface GeoResult { lat: number; lng: number; postal_code: string | null; provider: string }

const UA = process.env.GEOCODER_USER_AGENT ?? "PermitPulse/0.1";
let lastNominatimCall = 0;

async function nominatim(query: string): Promise<GeoResult | null> {
  // Nominatim usage policy: max 1 request/second, identifying User-Agent.
  const wait = 1100 - (Date.now() - lastNominatimCall);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastNominatimCall = Date.now();
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=1&countrycodes=ca&q=${encodeURIComponent(query)}`;
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`nominatim ${res.status}`);
  const j = (await res.json()) as any[];
  if (!j.length) return null;
  return { lat: Number(j[0].lat), lng: Number(j[0].lon), postal_code: j[0].address?.postcode ?? null, provider: "nominatim" };
}

async function mapbox(query: string): Promise<GeoResult | null> {
  const token = process.env.MAPBOX_TOKEN;
  if (!token) throw new Error("MAPBOX_TOKEN not set");
  const url = `https://api.mapbox.com/search/geocode/v6/forward?country=ca&limit=1&types=address&q=${encodeURIComponent(query)}&access_token=${token}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`mapbox ${res.status}`);
  const j = (await res.json()) as any;
  const f = j.features?.[0];
  if (!f) return null;
  const [lng, lat] = f.geometry.coordinates;
  return { lat, lng, postal_code: f.properties?.context?.postcode?.name ?? null, provider: "mapbox" };
}

export async function geocode(db: PoolClient, normalizedAddress: string, city: string, province: string, opts: { offline: boolean }): Promise<GeoResult | null> {
  const query = `${normalizedAddress}, ${city}, ${province}, Canada`;
  const cached = await db.query("SELECT lat, lng, postal_code, provider FROM geocode_cache WHERE query=$1", [query]);
  if (cached.rowCount) {
    const r = cached.rows[0];
    return r.lat == null ? null : { lat: r.lat, lng: r.lng, postal_code: r.postal_code, provider: r.provider };
  }
  if (opts.offline) return null;

  let result: GeoResult | null = null;
  try {
    result = (process.env.GEOCODER ?? "nominatim") === "mapbox" ? await mapbox(query) : await nominatim(query);
  } catch (e) {
    console.warn(`[geocode] ${query}: ${(e as Error).message}`);
    return null; // don't cache transient failures
  }
  await db.query(
    "INSERT INTO geocode_cache(query, lat, lng, postal_code, provider) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",
    [query, result?.lat ?? null, result?.lng ?? null, result?.postal_code ?? null, result?.provider ?? "none"],
  );
  return result;
}
