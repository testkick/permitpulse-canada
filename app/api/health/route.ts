import { NextResponse } from "next/server";
import { q } from "@/lib/db";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const [r] = await q<{ n: number }>("SELECT count(*)::int AS n FROM projects");
    return NextResponse.json({ ok: true, projects: r.n });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}
