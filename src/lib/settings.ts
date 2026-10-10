import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";

// Values that change without a deploy live in the `settings` table. Each key has a schema; a missing
// or invalid value reads as null and the feature that needs it reports itself as not configured.
export const settingSchemas = {
  /** Consultation slots (decided 2026-10-10: 30 min, Mon–Fri 10:00–19:00 IST, 30 min buffer, 2 h notice). */
  consultation_rules: z.object({
    duration_minutes: z.number().int().positive(),
    /** ISO weekdays: 1 = Monday … 7 = Sunday. */
    weekdays: z.array(z.number().int().min(1).max(7)).min(1),
    start_hour: z.number().int().min(0).max(23),
    end_hour: z.number().int().min(1).max(24),
    min_notice_hours: z.number().nonnegative(),
    /** Gap kept free either side of a consultation. */
    buffer_minutes: z.number().int().nonnegative(),
  }),
  /** How far ahead the booking step may look for a slot: 14 days (decided 2026-10-10). */
  booking_horizon_days: z.number().int().min(1).max(60),
  vaani_rate: z.object({ inr_per_minute: z.number().nonnegative(), source: z.string().optional() }),
  gemini_pricing: z.object({
    model: z.string(),
    input_usd_per_million: z.number().nonnegative(),
    output_usd_per_million: z.number().nonnegative(),
    usd_to_inr: z.number().positive(),
  }),
  fixed_monthly: z.array(z.object({ label: z.string(), amount_inr: z.number().nonnegative() })),
} as const;

export type SettingKey = keyof typeof settingSchemas;
export type SettingValue<K extends SettingKey> = z.infer<(typeof settingSchemas)[K]>;

export async function getSetting<K extends SettingKey>(key: K): Promise<SettingValue<K> | null> {
  const db = await getDb();
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, key));
  if (!row) return null;
  const parsed = settingSchemas[key].safeParse(row.value);
  return parsed.success ? (parsed.data as SettingValue<K>) : null;
}

export async function setSetting<K extends SettingKey>(key: K, value: SettingValue<K>) {
  const db = await getDb();
  const v = settingSchemas[key].parse(value);
  await db
    .insert(schema.settings)
    .values({ key, value: v })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value: v } });
}
