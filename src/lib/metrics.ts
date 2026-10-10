import { and, eq, gte, isNotNull, lt } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { VERDICTS, type Verdict } from "@/lib/db/schema";
import { isInHours } from "@/lib/time";
import { getSetting } from "@/lib/settings";

export type Range = { from: Date; to: Date };

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

export async function dashboardMetrics({ from, to }: Range) {
  const db = await getDb();

  const callRows = await db
    .select({ id: schema.calls.id, startedAt: schema.calls.startedAt })
    .from(schema.calls)
    .where(and(gte(schema.calls.startedAt, from), lt(schema.calls.startedAt, to), isNotNull(schema.calls.transcript)));
  const inHours = callRows.filter((c) => c.startedAt && isInHours(c.startedAt)).length;

  const enquiryRows = await db
    .select({ verdict: schema.enquiries.verdict, handoffMs: schema.enquiries.handoffMs, bookingStatus: schema.enquiries.bookingStatus })
    .from(schema.enquiries)
    .innerJoin(schema.calls, eq(schema.calls.id, schema.enquiries.callId))
    .where(and(gte(schema.calls.startedAt, from), lt(schema.calls.startedAt, to)));

  const verdicts = Object.fromEntries(VERDICTS.map((v) => [v, 0])) as Record<Verdict, number>;
  let pending = 0;
  for (const e of enquiryRows) {
    if (e.verdict) verdicts[e.verdict]++;
    else pending++;
  }
  const superHot = enquiryRows.filter((e) => e.verdict === "super_hot");
  const superHotNotified = superHot.filter((e) => e.handoffMs != null);
  const handoffs = enquiryRows.map((e) => e.handoffMs).filter((x): x is number => x != null);
  const bookable = enquiryRows.filter((e) => e.verdict === "super_hot" || e.verdict === "hot");

  const costRows = await db
    .select({ kind: schema.costLines.kind, amountInr: schema.costLines.amountInr })
    .from(schema.costLines)
    .where(and(gte(schema.costLines.at, from), lt(schema.costLines.at, to)));
  const byKind = { vaani: 0, gemini: 0, fixed: 0 };
  for (const c of costRows) byKind[c.kind] += Number(c.amountInr);
  const total = byKind.vaani + byKind.gemini + byKind.fixed;

  const [vaaniRate, geminiPricing, fixed] = await Promise.all([
    getSetting("vaani_rate"),
    getSetting("gemini_pricing"),
    getSetting("fixed_monthly"),
  ]);
  const missingRates = [!vaaniRate && "Vaani per-minute rate", !geminiPricing && "Gemini token pricing", !fixed && "fixed monthly costs"].filter(
    Boolean,
  ) as string[];

  return {
    calls: { total: callRows.length, inHours, afterHours: callRows.length - inHours },
    enquiries: enquiryRows.length,
    verdicts,
    pending,
    handoff: {
      medianMs: median(handoffs),
      superHotTotal: superHot.length,
      superHotWithin5: superHotNotified.filter((e) => e.handoffMs! <= 5 * 60_000).length,
    },
    booking: {
      booked: bookable.filter((e) => e.bookingStatus === "booked").length,
      unbooked: bookable.filter((e) => e.bookingStatus === "unbooked").length,
      bookable: bookable.length,
    },
    cost: {
      total,
      byKind,
      perCall: callRows.length ? total / callRows.length : null,
      perSuperHot: superHot.length ? total / superHot.length : null,
      missingRates,
    },
  };
}

export type DashboardMetrics = Awaited<ReturnType<typeof dashboardMetrics>>;
