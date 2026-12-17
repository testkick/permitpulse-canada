import { NextResponse } from "next/server";
import { enrichBatch } from "@/lib/enrichment";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Up to 10 pending stakeholders, repeat builders first. Body: { limit?: 1-10, repeatOnly?: boolean (default true) }
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const results = await enrichBatch({ limit: Number(body?.limit) || 10, repeatOnly: body?.repeatOnly !== false });
  return NextResponse.json({ processed: results.length, results });
}
