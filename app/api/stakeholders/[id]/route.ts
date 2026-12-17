import { NextResponse } from "next/server";
import { z } from "zod";
import { q } from "@/lib/db";
import { formatPhone } from "@/lib/enrichment";
import { publicStakeholder, STAKEHOLDER_PUBLIC } from "@/lib/stakeholder-view";

export const dynamic = "force-dynamic";

const Body = z.object({
  contact_name: z.string().trim().max(200).nullable().optional(),
  email: z.union([z.string().trim().email().max(320), z.literal(""), z.null()]).optional(),
  phone: z.string().trim().max(40).nullable().optional(),
});

// Manual edit: the edited fields are recorded in manual_fields and enrichment never overwrites them.
export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const id = Number(params.id);
  if (!Number.isInteger(id)) return NextResponse.json({ error: "bad id" }, { status: 400 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "invalid" }, { status: 400 });
  const patch: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(parsed.data)) if (v !== undefined) patch[k] = v === "" ? null : v;
  if (patch.phone) {
    const p = formatPhone(patch.phone);
    if (!p) return NextResponse.json({ error: "Phone must be a 10-digit North American number" }, { status: 400 });
    patch.phone = p;
  }
  const fields = Object.keys(patch);
  if (!fields.length) return NextResponse.json({ error: "nothing to update" }, { status: 400 });
  const sets = fields.map((f, i) => `${f} = $${i + 2}`).join(", ");
  const [row] = await q(
    `UPDATE stakeholders s SET ${sets}, enrichment_source = 'manual',
       manual_fields = (SELECT array_agg(DISTINCT x) FROM unnest(s.manual_fields || $${fields.length + 2}::text[]) x)
     WHERE s.id = $1 RETURNING ${STAKEHOLDER_PUBLIC}`,
    [id, ...fields.map((f) => patch[f]), fields],
  );
  if (!row) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ stakeholder: publicStakeholder(row) });
}
