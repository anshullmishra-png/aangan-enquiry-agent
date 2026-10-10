import {
  bigserial,
  boolean,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
  index,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import type { EmailDraft, EnquiryFields } from "@/lib/analysis/schema";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const designers = pgTable("designers", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  telegramChatId: text("telegram_chat_id"),
  // Maps the host Calendly assigns to a designer.
  calendlyUserUri: text("calendly_user_uri").unique(),
  active: boolean("active").notNull().default(true),
});

export const calls = pgTable(
  "calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vaaniCallId: text("vaani_call_id").notNull().unique(),
    fromNumber: text("from_number"),
    startedAt: ts("started_at"),
    endedAt: ts("ended_at"),
    durationS: integer("duration_s"),
    transcript: text("transcript"),
    vaaniRaw: jsonb("vaani_raw").$type<Record<string, unknown>>(),
    answeredInS: integer("answered_in_s"),
    source: text("source").notNull().default("phone"),
    mergedIntoCallId: uuid("merged_into_call_id").references((): AnyPgColumn => calls.id),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("calls_from_number_idx").on(t.fromNumber, t.startedAt)],
);

/** Labels Vaani returns. */
export const VAANI_VERDICTS = ["super_hot", "hot", "nurture", "decline", "escalate"] as const;
/** Every verdict an enquiry can carry: Vaani's, plus `missed` and `unclassified`, which the app sets. */
export const VERDICTS = [...VAANI_VERDICTS, "missed", "unclassified"] as const;
export type VaaniVerdict = (typeof VAANI_VERDICTS)[number];
export type Verdict = (typeof VERDICTS)[number];

export const BOOKING_STATUSES = ["booked", "unbooked", "not_needed"] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const enquiries = pgTable(
  "enquiries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    callId: uuid("call_id")
      .notNull()
      .unique()
      .references(() => calls.id),
    verdict: text("verdict").$type<Verdict>(),
    verdictReason: text("verdict_reason"),
    rankingRaw: jsonb("ranking_raw").$type<Record<string, unknown>>(),
    // Only if Vaani returns one. Never computed by this app.
    score: integer("score"),
    fields: jsonb("fields").$type<EnquiryFields>(),
    notes: jsonb("notes").$type<string[]>(),
    brief: text("brief"),
    emailDraft: jsonb("email_draft").$type<EmailDraft>(),
    designerId: uuid("designer_id").references(() => designers.id),
    preferredSlot: text("preferred_slot"),
    // Earliest date the caller said suits them; the booking step looks for slots from here.
    preferredDateFrom: text("preferred_date_from"),
    bookedSlot: ts("booked_slot"),
    bookingStatus: text("booking_status").$type<BookingStatus>(),
    bookingProblem: text("booking_problem"),
    hubspotContactId: text("hubspot_contact_id"),
    hubspotDealId: text("hubspot_deal_id"),
    calendlyEventUri: text("calendly_event_uri"),
    calendlyInviteeUri: text("calendly_invitee_uri"),
    telegramMessageId: text("telegram_message_id"),
    resendEmailId: text("resend_email_id"),
    // Which verdict the last notification was for, so a redial merge that changes the verdict re-notifies.
    notifiedVerdict: text("notified_verdict").$type<Verdict>(),
    notifiedAt: ts("notified_at"),
    handoffMs: integer("handoff_ms"),
    analysedAt: ts("analysed_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("enquiries_created_idx").on(t.createdAt), index("enquiries_verdict_idx").on(t.verdict)],
);

export const STAGES = ["ingest", "analyse", "hubspot", "book", "notify"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_STATUSES = ["started", "success", "failed", "skipped", "blocked"] as const;
export type StageStatus = (typeof STAGE_STATUSES)[number];

export const pipelineEvents = pgTable(
  "pipeline_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    callId: uuid("call_id")
      .notNull()
      .references(() => calls.id),
    stage: text("stage").$type<Stage>().notNull(),
    status: text("status").$type<StageStatus>().notNull(),
    attempt: integer("attempt").notNull().default(1),
    error: text("error"),
    // Non-sensitive detail about the attempt (never transcripts or phone numbers).
    detail: jsonb("detail").$type<Record<string, unknown>>(),
    at: ts("at").notNull().defaultNow(),
  },
  (t) => [index("pipeline_events_call_idx").on(t.callId, t.stage, t.at)],
);

export const COST_KINDS = ["vaani", "gemini", "fixed"] as const;
export type CostKind = (typeof COST_KINDS)[number];

export const costLines = pgTable(
  "cost_lines",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    callId: uuid("call_id").references(() => calls.id),
    kind: text("kind").$type<CostKind>().notNull(),
    quantity: numeric("quantity", { mode: "number" }).notNull(),
    unit: text("unit").notNull(),
    amountInr: numeric("amount_inr", { mode: "number" }).notNull(),
    at: ts("at").notNull().defaultNow(),
  },
  (t) => [index("cost_lines_at_idx").on(t.at)],
);

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
});

export type Designer = typeof designers.$inferSelect;
export type Call = typeof calls.$inferSelect;
export type Enquiry = typeof enquiries.$inferSelect;
export type PipelineEvent = typeof pipelineEvents.$inferSelect;
