import { z } from "zod";

export const CRITERIA_KEYS = ["real_project", "service_area", "timeline", "budget", "decision_maker"] as const;
export type CriterionKey = (typeof CRITERIA_KEYS)[number];

export const CRITERIA_LABELS: Record<CriterionKey, string> = {
  real_project: "Real project",
  service_area: "Service area",
  timeline: "Realistic timeline",
  budget: "Budget band",
  decision_maker: "Decision-maker",
};

const criterion = z.object({
  status: z.enum(["pass", "fail", "unclear"]),
  evidence: z
    .string()
    .describe("A short quote from the transcript that supports the status, or 'not discussed' if nothing was said."),
});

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
  decision_maker: nullableText("Who decides and whether the caller is authorised."),
  referral: nullableText("How they found the studio or who referred them."),
});
export type EnquiryFields = z.infer<typeof enquiryFieldsSchema>;

export const criteriaSchema = z.object({
  real_project: criterion,
  service_area: criterion,
  timeline: criterion,
  budget: criterion,
  decision_maker: criterion,
});
export type Criteria = z.infer<typeof criteriaSchema>;

// Studio pricing must never appear in anything we generate. A caller's own volunteered budget is fine.
const RATE_PATTERN = /(?:₹|rs\.?|inr)\s*[\d,.]+\s*(?:k|lakh|lac)?\s*(?:\/|per)\s*(?:sq|square)/i;
const noRates = (s: string) => !RATE_PATTERN.test(s);

export const analysisSchema = z.object({
  verdict: z.enum(["hot", "nurture", "decline", "escalate", "missed"]),
  score: z.number().int().min(0).max(100).describe("0–100: how strongly this enquiry fits the rubric."),
  reason: z
    .string()
    .min(1)
    .refine(noRates, "contains a pricing figure")
    .describe("One or two plain sentences explaining the verdict, for Nikhil."),
  headline: z
    .string()
    .min(1)
    .refine(noRates, "contains a pricing figure")
    .describe("The reason in at most 8 words, for an email subject."),
  fields: enquiryFieldsSchema,
  criteria: criteriaSchema,
  flags: z
    .array(z.string().refine(noRates, "contains a pricing figure"))
    .describe("Short notes the designer must know: unclear criteria, sensitivities, risks. Empty if none."),
  brief: z
    .string()
    .min(1)
    .refine(noRates, "contains a pricing figure")
    .describe("Designer handoff brief, 3–6 short sentences, so the designer need not re-ask anything."),
  preferred_slot: nullableText("Caller's stated availability for a callback or consultation, in their words."),
  preferred_date_from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .describe("Earliest date (YYYY-MM-DD) the caller said suits them for the consultation. Null if they gave none."),
  pricing_asked: z.boolean().describe("True if the caller asked about price."),
});
export type Analysis = z.infer<typeof analysisSchema>;

export const analysisJsonSchema = z.toJSONSchema(analysisSchema, { target: "draft-2020-12", io: "input" });
