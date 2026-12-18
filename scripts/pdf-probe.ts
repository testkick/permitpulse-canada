// Temporary: dump positioned text from PDFs (URLs in PROBE_URLS) to stdout, for building parsers.
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
(async () => {
  for (const url of (process.env.PROBE_URLS ?? "").split(/\s+/).filter(Boolean)) {
    const buf = new Uint8Array(await (await fetch(url, { headers: { "User-Agent": "PermitPulse/0.1" } })).arrayBuffer());
    const doc = await getDocument({ data: buf, useSystemFonts: true }).promise;
    console.log(`##PDF ${url} pages=${doc.numPages}`);
    for (let p = 1; p <= Math.min(doc.numPages, Number(process.env.PROBE_PAGES ?? 2)); p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const lines: string[] = [];
      for (const it of tc.items as any[]) if (it.str?.trim()) lines.push(`${p}|${Math.round(it.transform[5])}|${Math.round(it.transform[4])}|${Math.round(it.width)}|${it.str}`);
      for (let i = 0; i < lines.length; i += 40) console.log(lines.slice(i, i + 40).join("\n"));
    }
  }
  setTimeout(() => process.exit(0), 1000);
})();
