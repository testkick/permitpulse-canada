import { NextResponse } from "next/server";
import { enrichStakeholder } from "@/lib/enrichment";
import { publicStakeholder } from "@/lib/stakeholder-view";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Runs the waterfall for one stakeholder. Cached for 30 days; repeat clicks cost nothing.
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const id = Number(params.id);
  if (!Number.isInteger(id)) return NextResponse.json({ error: "bad id" }, { status: 400 });
  const body = await req.json().catch(() => ({}));
  try {
    const r = await enrichStakeholder(id, { force: body?.force === true });
    if (r.capped) return NextResponse.json({ ...r, error: "Daily enrichment limit reached. Try again tomorrow." }, { status: 429 });
    return NextResponse.json({ status: r.status, cached: !!r.cached, copiedFrom: r.copiedFrom ?? null, steps: r.steps, stakeholder: publicStakeholder(r.stakeholder) });
  } catch (e) {
    const msg = (e as Error).message;
    return NextResponse.json({ error: msg }, { status: msg === "stakeholder not found" ? 404 : 500 });
  }
}
