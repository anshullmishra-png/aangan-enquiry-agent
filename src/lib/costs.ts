import { and, eq, gte, isNull, lt } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { istMonthStart } from "@/lib/time";

/** Adds this month's fixed cost lines (Vercel, Neon, …) from settings, once per IST month. */
export async function ensureFixedCosts(now = new Date()) {
  const fixed = await getSetting("fixed_monthly");
  if (!fixed?.length) return { added: 0 };
  const db = await getDb();
  const monthStart = istMonthStart(now);
  const nextMonth = istMonthStart(new Date(monthStart.getTime() + 32 * 86_400_000));
  const existing = await db
    .select({ unit: schema.costLines.unit })
    .from(schema.costLines)
    .where(
      and(
        eq(schema.costLines.kind, "fixed"),
        isNull(schema.costLines.callId),
        gte(schema.costLines.at, monthStart),
        lt(schema.costLines.at, nextMonth),
      ),
    );
  const have = new Set(existing.map((e) => e.unit));
  const missing = fixed.filter((f) => !have.has(`month: ${f.label}`));
  for (const f of missing) {
    await db.insert(schema.costLines).values({ kind: "fixed", quantity: 1, unit: `month: ${f.label}`, amountInr: f.amount_inr, at: monthStart });
  }
  return { added: missing.length };
}
