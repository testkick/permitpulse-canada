// Positioned text from PDF permit reports (Burnaby daily, Vaughan monthly).
// Parsers work on a flat list of text items in reading order: page, then top-to-bottom, then left-to-right.
import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface PdfItem { page: number; y: number; x: number; w: number; str: string }

const UA = process.env.GEOCODER_USER_AGENT ?? "PermitPulse/0.1";

export function sortItems(items: PdfItem[]): PdfItem[] {
  // Items on one visual line can differ by a point or two in y; parsers use sameLine() with a tolerance for that.
  return [...items].sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x);
}

export async function fetchText(url: string, timeoutMs = 30_000): Promise<string> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA }, signal: ctl.signal });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
    return await res.text();
  } finally { clearTimeout(t); }
}

export async function fetchPdfItems(url: string, timeoutMs = 60_000): Promise<PdfItem[]> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  let data: Uint8Array;
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA }, signal: ctl.signal });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
    data = new Uint8Array(await res.arrayBuffer());
  } finally { clearTimeout(t); }
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await getDocument({ data, useSystemFonts: true, isEvalSupported: false }).promise;
  const items: PdfItem[] = [];
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      for (const it of tc.items as any[]) {
        const str = String(it.str ?? "").trim();
        if (str) items.push({ page: p, y: Math.round(it.transform[5]), x: Math.round(it.transform[4]), w: Math.round(it.width), str });
      }
      page.cleanup();
    }
  } finally { await doc.destroy(); }
  return sortItems(items);
}

/** Fixture format, one item per line: page|y|x|width|text (what scripts/pdf-probe.ts prints). */
export function parseItemDump(text: string): PdfItem[] {
  const items = text.split("\n").filter(Boolean).map((l) => {
    const [page, y, x, w, ...rest] = l.split("|");
    return { page: Number(page), y: Number(y), x: Number(x), w: Number(w), str: rest.join("|").trim() };
  }).filter((i) => i.str && Number.isFinite(i.page));
  return sortItems(items);
}

export function loadPdfFixture(name: string): PdfItem[] {
  return parseItemDump(readFileSync(join(process.cwd(), "ingest", "fixtures", "pdf", `${name}.txt`), "utf8"));
}

/** Items on the same visual line as `ref` (±tol points), optionally within an x range. */
export function sameLine(items: PdfItem[], ref: PdfItem, tol = 2, xMin = -Infinity, xMax = Infinity) {
  return items.filter((i) => i.page === ref.page && Math.abs(i.y - ref.y) <= tol && i.x >= xMin && i.x < xMax);
}

export const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
