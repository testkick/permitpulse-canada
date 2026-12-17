import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ProjectStatus } from "../types";

export async function getJSON<T = any>(url: string, init: RequestInit = {}, timeoutMs = 30_000): Promise<T> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctl.signal, headers: { accept: "application/json", ...(init.headers ?? {}) } });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(t);
  }
}

export function isoDaysAgo(days: number) {
  return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
}

export function toDate(v: unknown): string | null {
  if (!v) return null;
  const d = new Date(String(v));
  return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

export function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : null;
}

export const SQFT_TO_SQM = 0.092903;

export function socrataHeaders(): Record<string, string> {
  return process.env.SOCRATA_APP_TOKEN ? { "X-App-Token": process.env.SOCRATA_APP_TOKEN } : {};
}

/** Map a free-text source status onto our 4-stage lifecycle. */
export function mapStatus(raw: unknown): ProjectStatus | null {
  const s = String(raw ?? "").toLowerCase();
  if (!s) return null;
  if (/complet|closed|final|occupan|terminé/.test(s)) return "completed";
  if (/issued|inspection|active|in progress|work not started|émis|delivre/.test(s)) return "issued";
  if (/review|examin|pending|plan check|response|ready for issu|hold/.test(s)) return "in_review";
  if (/applic|received|submitted|intake|open/.test(s)) return "applied";
  return null;
}

/**
 * Load a fixture in the source's native row shape. Any `__days_ago_<field>` key becomes
 * `<field>` = ISO date that many days before today, so seed data never goes stale.
 */
export function loadFixture<T = Record<string, any>>(name: string): T[] {
  const rows = JSON.parse(readFileSync(join(process.cwd(), "ingest", "fixtures", `${name}.json`), "utf8")) as any[];
  return rows.map((r) => {
    const out: any = {};
    for (const [k, v] of Object.entries(r)) {
      if (k.startsWith("__days_ago_")) out[k.slice("__days_ago_".length)] = new Date(Date.now() - Number(v) * 86_400_000).toISOString();
      else out[k] = v;
    }
    return out;
  });
}
