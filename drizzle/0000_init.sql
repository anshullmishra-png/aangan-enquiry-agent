CREATE TABLE "calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vaani_call_id" text NOT NULL,
	"from_number" text,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"duration_s" integer,
	"transcript" text,
	"vaani_raw" jsonb,
	"answered_in_s" integer,
	"source" text DEFAULT 'phone' NOT NULL,
	"merged_into_call_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "calls_vaani_call_id_unique" UNIQUE("vaani_call_id")
);
--> statement-breakpoint
CREATE TABLE "cost_lines" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"call_id" uuid,
	"kind" text NOT NULL,
	"quantity" numeric NOT NULL,
	"unit" text NOT NULL,
	"amount_inr" numeric NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "designers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"telegram_chat_id" text,
	"calendly_user_uri" text,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "designers_calendly_user_uri_unique" UNIQUE("calendly_user_uri")
);
--> statement-breakpoint
CREATE TABLE "enquiries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"call_id" uuid NOT NULL,
	"verdict" text,
	"verdict_reason" text,
	"ranking_raw" jsonb,
	"score" integer,
	"fields" jsonb,
	"notes" jsonb,
	"brief" text,
	"email_draft" jsonb,
	"designer_id" uuid,
	"preferred_slot" text,
	"preferred_date_from" text,
	"booked_slot" timestamp with time zone,
	"booking_status" text,
	"booking_problem" text,
	"hubspot_contact_id" text,
	"hubspot_deal_id" text,
	"calendly_event_uri" text,
	"calendly_invitee_uri" text,
	"telegram_message_id" text,
	"resend_email_id" text,
	"notified_verdict" text,
	"notified_at" timestamp with time zone,
	"handoff_ms" integer,
	"analysed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "enquiries_call_id_unique" UNIQUE("call_id")
);
--> statement-breakpoint
CREATE TABLE "pipeline_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"call_id" uuid NOT NULL,
	"stage" text NOT NULL,
	"status" text NOT NULL,
	"attempt" integer DEFAULT 1 NOT NULL,
	"error" text,
	"detail" jsonb,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_merged_into_call_id_calls_id_fk" FOREIGN KEY ("merged_into_call_id") REFERENCES "public"."calls"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cost_lines" ADD CONSTRAINT "cost_lines_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_designer_id_designers_id_fk" FOREIGN KEY ("designer_id") REFERENCES "public"."designers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_events" ADD CONSTRAINT "pipeline_events_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "calls_from_number_idx" ON "calls" USING btree ("from_number","started_at");--> statement-breakpoint
CREATE INDEX "cost_lines_at_idx" ON "cost_lines" USING btree ("at");--> statement-breakpoint
CREATE INDEX "enquiries_created_idx" ON "enquiries" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "enquiries_verdict_idx" ON "enquiries" USING btree ("verdict");--> statement-breakpoint
CREATE INDEX "pipeline_events_call_idx" ON "pipeline_events" USING btree ("call_id","stage","at");