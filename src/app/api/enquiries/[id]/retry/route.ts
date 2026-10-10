import { NextResponse, after } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { processEnquiry } from "@/lib/pipeline";

export const maxDuration = 300;

/** Replays the pipeline for one enquiry. Stages already done are skipped. */
export async function POST(req: Request, ctx: RouteContext<"/api/enquiries/[id]/retry">) {
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "not found" }, { status: 404 });
  const form = await req.formData().catch(() => null);
  const reanalyse = form?.get("reanalyse") === "1";
  const db = await getDb();
  const [enquiry] = await db.select().from(schema.enquiries).where(eq(schema.enquiries.id, id));
  if (!enquiry) return NextResponse.json({ error: "not found" }, { status: 404 });
  after(() => processEnquiry(enquiry.callId, { forceAnalyse: reanalyse }));
  return NextResponse.redirect(new URL(`/enquiries/${id}?retried=1`, req.url), 303);
}
