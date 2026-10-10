import { and, eq, gte, isNotNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { Designer } from "@/lib/db/schema";
import { getSetting } from "@/lib/settings";
import { calendarConfigured, findSlots, freeBusy } from "@/lib/integrations/calendar";

// Assignment rule (decided 2026-10-10): the active designer with the earliest free consultation slot
// gets the lead. Ties go to whoever this app booked least in the last 30 days, then by name.

export type SlotPick = { designer: Designer; start: Date; end: Date } | { problem: string; setup: boolean };

/** Earliest distinct free start times across all designers, for the Vaani availability tool. */
export async function earliestSlots(notBefore: Date, limit: number, now = new Date()): Promise<Date[] | null> {
  if (!calendarConfigured()) return null;
  const [rules, horizon] = await Promise.all([getSetting("consultation_rules"), getSetting("booking_horizon_days")]);
  if (!rules || !horizon) return null;
  const db = await getDb();
  const designers = await db
    .select()
    .from(schema.designers)
    .where(and(eq(schema.designers.active, true), isNotNull(schema.designers.calendarId)));
  const horizonEnd = new Date(now.getTime() + horizon * 86_400_000);
  const all = new Map<number, Date>();
  for (const d of designers) {
    try {
      const busy = await freeBusy(d.calendarId!, now, horizonEnd);
      for (const s of findSlots(rules, horizon, busy, notBefore, now, limit)) all.set(s.getTime(), s);
    } catch {
      // One unreadable calendar should not hide the others.
    }
  }
  return [...all.values()].sort((a, b) => a.getTime() - b.getTime()).slice(0, limit);
}

export async function pickEarliestSlot(notBefore: Date, now = new Date()): Promise<SlotPick> {
  if (!calendarConfigured()) return { problem: "Google Calendar is not set up (service account).", setup: true };
  const [rules, horizon] = await Promise.all([getSetting("consultation_rules"), getSetting("booking_horizon_days")]);
  if (!rules) return { problem: "Consultation rules are not set (setting consultation_rules).", setup: true };
  if (!horizon) return { problem: "How far ahead to book is not set (setting booking_horizon_days).", setup: true };

  const horizonEnd = new Date(now.getTime() + horizon * 86_400_000);
  if (notBefore >= horizonEnd) return { problem: `The caller's preferred date is more than ${horizon} days away.`, setup: false };

  const db = await getDb();
  const designers = await db
    .select()
    .from(schema.designers)
    .where(and(eq(schema.designers.active, true), isNotNull(schema.designers.calendarId)));
  if (!designers.length) return { problem: "No active designer has a calendar id. Run the designer seed.", setup: true };

  const recent = await db
    .select({ designerId: schema.enquiries.designerId })
    .from(schema.enquiries)
    .where(and(isNotNull(schema.enquiries.calendarEventId), gte(schema.enquiries.bookedSlot, new Date(now.getTime() - 30 * 86_400_000))));
  const load = new Map<string, number>();
  for (const r of recent) if (r.designerId) load.set(r.designerId, (load.get(r.designerId) ?? 0) + 1);

  const candidates: { designer: Designer; start: Date }[] = [];
  const failures: string[] = [];
  for (const d of designers) {
    try {
      const busy = await freeBusy(d.calendarId!, now, horizonEnd);
      const [start] = findSlots(rules, horizon, busy, notBefore, now, 1);
      if (start) candidates.push({ designer: d, start });
    } catch (err) {
      failures.push(`${d.name}: ${err instanceof Error ? err.message : "calendar error"}`);
    }
  }
  if (!candidates.length) {
    if (failures.length === designers.length) throw new Error(`No calendar could be read (${failures.join("; ")})`);
    return { problem: `No designer has a free ${rules.duration_minutes}-minute slot within ${horizon} days.`, setup: false };
  }
  candidates.sort(
    (a, b) =>
      a.start.getTime() - b.start.getTime() ||
      (load.get(a.designer.id) ?? 0) - (load.get(b.designer.id) ?? 0) ||
      a.designer.name.localeCompare(b.designer.name),
  );
  const best = candidates[0];
  return { designer: best.designer, start: best.start, end: new Date(best.start.getTime() + rules.duration_minutes * 60_000) };
}
