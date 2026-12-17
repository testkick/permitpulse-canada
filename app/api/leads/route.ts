import { NextResponse } from "next/server";
import { z } from "zod";
import { q } from "@/lib/db";
import { currentUserId } from "@/lib/user";

const Body = z.object({
  project_id: z.number().int().positive(),
  stage: z.enum(["new", "contacted", "quoting", "won", "ignored"]).optional(),
  notes: z.string().max(5000).optional(),
});

export async function PUT(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const { project_id, stage, notes } = parsed.data;
  const [row] = await q(
    `INSERT INTO leads_tracking (project_id, user_id, stage, notes) VALUES ($1, $2, COALESCE($3::lead_stage, 'new'), $4)
     ON CONFLICT (project_id, user_id) DO UPDATE SET
       stage = COALESCE($3::lead_stage, leads_tracking.stage),
       notes = COALESCE($4, leads_tracking.notes),
       updated_at = now()
     RETURNING stage, notes, updated_at`,
    [project_id, currentUserId(), stage ?? null, notes ?? null],
  );
  return NextResponse.json({ lead: row });
}
