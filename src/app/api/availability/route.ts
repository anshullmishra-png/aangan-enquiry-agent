import { NextResponse } from "next/server";
import { z } from "zod";
import { checkBearer } from "@/lib/auth";
import { earliestSlots } from "@/lib/booking";
import { formatIst, istDayStart } from "@/lib/time";

// Read-only consultation availability across the designers' Google Calendars, for a Vaani mid-call
// tool. Protected by AVAILABILITY_TOOL_SECRET. Vaani's dashboard takes a cURL for custom tools; the
// request format it sends is not documented, so this accepts GET with query params. No designer is
// named: the agent must never promise a designer.

const query = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  limit: z.coerce.number().int().min(1).max(5).default(3),
});

export async function GET(req: Request) {
  if (!checkBearer(req, "AVAILABILITY_TOOL_SECRET")) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const q = query.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!q.success) return NextResponse.json({ error: "invalid query" }, { status: 400 });

  const now = new Date();
  const from = q.data.from ? (istDayStart(q.data.from) ?? now) : now;
  try {
    const slots = await earliestSlots(from > now ? from : now, q.data.limit, now);
    if (!slots) return NextResponse.json({ slots: [], note: "Availability is not configured. Say a designer will confirm a time." });
    return NextResponse.json({ slots: slots.map((s) => ({ start: s.toISOString(), spoken: formatIst(s, "long") })) });
  } catch {
    return NextResponse.json({ slots: [], note: "Availability could not be checked. Say a designer will confirm a time." });
  }
}
