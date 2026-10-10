import { z } from "zod";

// Gemini's output. It extracts, writes a brief and drafts the email intro. It never ranks: the
// verdict and reason come from Vaani and are given to it as input.

const nullableText = (description: string) => z.string().nullable().describe(description);

export const enquiryFieldsSchema = z.object({
  name: nullableText("Caller's name as they said it. Null if not given."),
  phone: nullableText("Only if the caller says a number aloud. Null otherwise."),
  locality: nullableText("Area or locality of the site, e.g. 'Kothrud (Dahanukar Colony)'."),
  project_type: nullableText("e.g. 'Residential, 3BHK apartment', 'Commercial office', 'Restaurant'."),
  scope: nullableText("Rooms and work the caller wants done."),
  carpet_area: z.number().nullable().describe("Carpet area in sq ft as a number if stated. Null otherwise."),
  timeline: nullableText("Caller's timing in their words, e.g. 'done by March'."),
  budget_if_volunteered: nullableText("Only a budget the caller volunteered, in their words. Null if none."),
  decision_maker: nullableText("Who decides and whether the caller is authorised, as said on the call."),
  referral: nullableText("How they found the studio or who referred them."),
  email_if_given: nullableText("The email address the caller gave, exactly as finally confirmed. Null if none."),
  email_confirmed: z
    .boolean()
    .describe("True only if the agent read the email back and the caller clearly said yes. Otherwise false."),
});
export type EnquiryFields = z.infer<typeof enquiryFieldsSchema>;

// Studio pricing must never appear in anything we generate. A caller's own volunteered budget is fine.
const RATE_PATTERN = /(?:₹|rs\.?|inr)\s*[\d,.]+\s*(?:k|lakh|lac)?\s*(?:\/|per)\s*(?:sq|square)/i;
export const containsRate = (s: string) => RATE_PATTERN.test(s);
const noRates = (s: string) => !containsRate(s);

export const wordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

export const emailDraftSchema = z.object({
  subject: z
    .string()
    .min(1)
    .max(90)
    .refine(noRates, "contains a pricing figure")
    .describe("Email subject, at most 90 characters. Do not include the verdict tag; the app adds it."),
  intro: z
    .string()
    .min(1)
    .refine((s) => wordCount(s) <= 120, "intro is over 120 words")
    .refine(noRates, "contains a pricing figure")
    .describe("At most 120 words: who called, what they want, Vaani's verdict and reason, what the front desk should do next."),
});
export type EmailDraft = z.infer<typeof emailDraftSchema>;

export const analysisSchema = z.object({
  fields: enquiryFieldsSchema,
  notes: z
    .array(z.string().refine(noRates, "contains a pricing figure"))
    .describe("Things the designer should know that appear in the transcript. Empty if none."),
  brief: z
    .string()
    .min(1)
    .refine(noRates, "contains a pricing figure")
    .describe("Plain brief for the designer, 3–6 short sentences, consistent with Vaani's verdict."),
  email: emailDraftSchema,
  // Not in the brief's field list; kept (confirmed 2026-10-10) so booking can start after the caller's preference.
  preferred_slot: nullableText("Caller's stated availability for the consultation, in their words. Null if none."),
  preferred_date_from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .describe("Earliest date (YYYY-MM-DD) the caller said suits them for the consultation. Null if they gave none."),
});
export type Analysis = z.infer<typeof analysisSchema>;

export const analysisJsonSchema = z.toJSONSchema(analysisSchema, { target: "draft-2020-12", io: "input" });
