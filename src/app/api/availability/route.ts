import { NextResponse } from "next/server";
import { and, eq, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { checkBearer } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { calendarConfigured, findSlots, freeBusy } from "@/lib/integrations/calendar";
import { formatIst, istDayStart } from "@/lib/time";

// Read-only consultation availability for a Vaani tool, protected by AVAILABILITY_TOOL_SECRET.
// Vaani's docs do not yet document mid-call HTTPS tools, so nothing calls this today. Designer
// names are never returned: the agent must not promise a designer.

const query = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  designer_id: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(5).default(3),
});

export async function GET(req: Request) {
  if (!checkBearer(req, "AVAILABILITY_TOOL_SECRET")) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const q = query.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!q.success) return NextResponse.json({ error: "invalid query" }, { status: 400 });

  const rules = await getSetting("consultation_rules");
  if (!rules || !calendarConfigured()) return NextResponse.json({ slots: [], note: "Availability not configured. A designer will confirm a time." });

  const db = await getDb();
  const designers = await db
    .select()
    .from(schema.designers)
    .where(
      and(
        eq(schema.designers.active, true),
        isNotNull(schema.designers.calendarId),
        q.data.designer_id ? eq(schema.designers.id, q.data.designer_id) : undefined,
      ),
    );

  const now = new Date();
  const from = q.data.from ? (istDayStart(q.data.from) ?? now) : now;
  const horizonEnd = new Date(now.getTime() + rules.horizon_days * 86_400_000);
  const all: { start: Date; designerId: string }[] = [];
  for (const d of designers) {
    try {
      const busy = await freeBusy(d.calendarId!, now, horizonEnd);
      for (const s of findSlots(rules, busy, from, now, q.data.limit)) all.push({ start: s, designerId: d.id });
    } catch {
      // One unreadable calendar should not hide the others.
    }
  }
  const seen = new Set<number>();
  const slots = all
    .sort((a, b) => a.start.getTime() - b.start.getTime())
    .filter((s) => !seen.has(s.start.getTime()) && seen.add(s.start.getTime()))
    .slice(0, q.data.limit)
    .map((s) => ({ start: s.start.toISOString(), spoken: `${formatIst(s.start, "long")}` }));
  return NextResponse.json({ slots, duration_minutes: rules.duration_minutes });
}
