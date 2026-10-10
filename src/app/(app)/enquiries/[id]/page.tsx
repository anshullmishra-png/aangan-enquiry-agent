import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getEnquiryDetail, latestByStage } from "@/lib/enquiry-queries";
import { STAGES, type PipelineEvent, type Stage } from "@/lib/db/schema";
import { parseTranscript } from "@/lib/transcript";
import { formatIst, isInHours } from "@/lib/time";
import { duration, inr } from "@/lib/format";
import { hubspotRecordUrl } from "@/lib/integrations/hubspot";
import { ErrorPanel, Notice, StatusDot, UnbookedMarker, VERDICT_LABEL, VerdictBadge } from "@/components/ui";

export const metadata: Metadata = { title: "Enquiry" };
export const dynamic = "force-dynamic";

const STAGE_LABEL: Record<Stage, string> = {
  ingest: "Call received",
  analyse: "Verdict and write-up",
  hubspot: "HubSpot",
  book: "Calendly booking",
  notify: "Notification",
};

// Calendly has no documented deep link to one scheduled event in its web app; this opens the list.
const CALENDLY_EVENTS_URL = "https://calendly.com/app/scheduled_events/user/me";

export default async function EnquiryPage({ params, searchParams }: PageProps<"/enquiries/[id]">) {
  const { id } = await params;
  const retried = (await searchParams).retried === "1";
  if (!z.string().uuid().safeParse(id).success) notFound();

  let data: Awaited<ReturnType<typeof getEnquiryDetail>>;
  try {
    data = await getEnquiryDetail(id);
  } catch (err) {
    return <ErrorPanel title="This enquiry could not be loaded." body={err instanceof Error ? err.message : "Unknown error"} />;
  }
  if (!data) notFound();

  const { enquiry: e, designer, calls, events, costs } = data;
  const primary = calls.find((c) => c.id === e.callId) ?? calls[0];
  const latest = latestByStage(events.filter((ev) => ev.callId === e.callId || ev.stage === "ingest"));
  const totalDuration = calls.reduce((s, c) => s + (c.durationS ?? 0), 0);
  const cost = costs.reduce((s, c) => s + Number(c.amountInr), 0);
  const notifyEvent = latest.notify;
  const notifyDetail = notifyEvent?.detail as { channel?: string; subject?: string; fallback?: string } | null;
  const hubspotContact = e.hubspotContactId ? hubspotRecordUrl("contact", e.hubspotContactId) : null;
  const hubspotDeal = e.hubspotDealId ? hubspotRecordUrl("deal", e.hubspotDealId) : null;
  const title = e.fields?.name ?? primary?.fromNumber ?? "Unknown caller";
  const unbooked = e.bookingStatus === "unbooked";
  const appSet = e.verdict === "missed" || e.verdict === "unclassified";

  return (
    <article>
      <Link href="/enquiries" className="micro mb-8 inline-flex items-center gap-2 text-ink/60 transition-colors hover:text-ink">
        <span aria-hidden>←</span> All enquiries
      </Link>

      {unbooked && (
        <div role="alert" className="mb-10 bg-alert px-6 py-5 text-paper">
          <p className="micro mb-2 opacity-80">Not booked</p>
          <p className="font-serif text-2xl leading-snug">This {e.verdict === "super_hot" ? "super hot" : "hot"} lead has no consultation booked.</p>
          <p className="mt-2 text-sm leading-relaxed text-paper/85">
            {e.bookingProblem ?? "The booking could not be made."} {e.resendEmailId ? "The front desk was emailed with [UNBOOKED]." : ""} Call the caller and book by hand.
          </p>
        </div>
      )}

      <header className="mb-12 border-b border-stone-2 pb-10">
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <VerdictBadge verdict={e.verdict} />
          {unbooked && <UnbookedMarker />}
          {e.score != null && <span className="micro text-ink/60">Vaani score {e.score}</span>}
        </div>
        <h1 className="font-serif text-4xl leading-tight tracking-tight md:text-5xl">{title}</h1>
        <p className="mt-4 text-sm leading-relaxed text-ink/70">
          {formatIst(primary?.startedAt, "long")} IST · {primary?.startedAt ? (isInHours(primary.startedAt) ? "in office hours" : "after hours") : ""} ·{" "}
          {duration(totalDuration * 1000)}
          {calls.length > 1 && <> · {calls.length} calls from the same number, merged</>}
        </p>
      </header>

      {retried && (
        <div className="mb-8">
          <Notice>Replay started. Stages already done are skipped. Reload in a few seconds to see the result.</Notice>
        </div>
      )}

      <div className="grid gap-16 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-20">
        <div className="min-w-0 space-y-14">
          <section aria-labelledby="why">
            <p id="why" className="eyebrow mb-4">
              {appSet ? `Why it is ${VERDICT_LABEL[e.verdict!].toLowerCase()}` : "Vaani's verdict and reason"}
            </p>
            {e.verdict ? (
              <>
                <p className="font-serif text-2xl leading-snug">{e.verdictReason ?? "Vaani gave no reason."}</p>
                <p className="mt-3 text-xs text-ink/50">{appSet ? "Set by this app, not by Vaani." : "Ranked by Vaani. This app does not change it."}</p>
              </>
            ) : (
              <p className="text-ink/70">Not processed yet. See the pipeline on the right.</p>
            )}
          </section>

          {e.notes && (
            <section aria-labelledby="notes">
              <h2 id="notes" className="eyebrow mb-4">
                Notes for the designer
              </h2>
              {e.notes.length ? (
                <ul className="space-y-2">
                  {e.notes.map((n) => (
                    <li key={n} className="border-l-2 border-brass bg-bone/60 px-4 py-3 text-sm leading-relaxed">
                      {n}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink/60">None.</p>
              )}
            </section>
          )}

          {e.brief && (
            <section aria-labelledby="brief">
              <h2 id="brief" className="eyebrow mb-4">
                Designer brief
              </h2>
              <p className="max-w-prose leading-relaxed">{e.brief}</p>
            </section>
          )}

          <section aria-labelledby="caller">
            <h2 id="caller" className="eyebrow mb-4">
              Caller
            </h2>
            <dl className="grid grid-cols-1 border-t border-stone-2 sm:grid-cols-2">
              {(
                [
                  ["Name", e.fields?.name],
                  ["Phone", e.fields?.phone ?? primary?.fromNumber],
                  ["Email", e.fields?.email_if_given ? `${e.fields.email_if_given} · ${e.fields.email_confirmed ? "confirmed on the call" : "not confirmed"}` : null],
                  ["Locality", e.fields?.locality],
                  ["Project type", e.fields?.project_type],
                  ["Scope", e.fields?.scope],
                  ["Carpet area", e.fields?.carpet_area != null ? `${e.fields.carpet_area.toLocaleString("en-IN")} sq ft` : null],
                  ["Timeline", e.fields?.timeline],
                  ["Budget (volunteered)", e.fields?.budget_if_volunteered],
                  ["Decision-maker", e.fields?.decision_maker],
                  ["Referral", e.fields?.referral],
                  ["Preferred time", e.preferredSlot],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="border-b border-stone-2 py-3 sm:odd:pr-6">
                  <dt className="micro mb-1 text-ink/50">{label}</dt>
                  <dd className={value ? "text-sm leading-relaxed break-words" : "text-sm text-ink/40"}>{value ?? "Not given"}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section aria-labelledby="transcript">
            <h2 id="transcript" className="eyebrow mb-4">
              Transcript
            </h2>
            <div className="space-y-10">
              {calls.map((c, i) => {
                const turns = parseTranscript(c.transcript);
                return (
                  <div key={c.id}>
                    {calls.length > 1 && (
                      <p className="micro mb-3 text-ink/60">
                        Call {i + 1} · {formatIst(c.startedAt, "time")} · {duration((c.durationS ?? 0) * 1000)}
                      </p>
                    )}
                    {turns.length ? (
                      <ol className="space-y-4 border-l border-stone-2 pl-5">
                        {turns.map((t, j) => (
                          <li key={j} className="text-sm leading-relaxed">
                            <span className={`micro mr-2 ${t.speaker === "agent" ? "text-brass" : "text-ink"}`}>{t.speaker === "agent" ? "Agent" : "Caller"}</span>
                            <span className={t.speaker === "agent" ? "text-ink/70" : ""}>{t.text}</span>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <p className="text-sm text-ink/50">No conversation on this call.</p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {e.rankingRaw && Object.keys(e.rankingRaw).length > 0 && (
            <details className="border-t border-stone-2 pt-4 text-sm">
              <summary className="micro cursor-pointer text-ink/60">{"Vaani's raw ranking payload"}</summary>
              <pre className="mt-3 overflow-x-auto bg-bone/60 p-4 text-xs leading-relaxed">{JSON.stringify(e.rankingRaw, null, 2)}</pre>
            </details>
          )}
        </div>

        <aside className="space-y-12 lg:sticky lg:top-28 lg:self-start">
          <section aria-labelledby="pipeline" className="border border-stone-2 bg-bone/40 p-6">
            <h2 id="pipeline" className="eyebrow mb-5">
              Pipeline
            </h2>
            <ol className="space-y-5">
              {STAGES.map((s) => (
                <StageRow key={s} stage={s} event={latest[s] ?? null} attempts={events.filter((ev) => ev.stage === s && ev.callId === e.callId).length} />
              ))}
            </ol>
            <form action={`/api/enquiries/${e.id}/retry`} method="post" className="mt-6 space-y-3">
              <button className="h-11 w-full bg-ink px-6 text-sm font-medium text-paper transition-colors hover:bg-ink/90">Retry pipeline</button>
              <label className="flex items-center gap-2 text-xs text-ink/60">
                <input type="checkbox" name="reanalyse" value="1" className="accent-ink" /> Also redo the write-up (Gemini)
              </label>
            </form>
          </section>

          <section aria-labelledby="booking">
            <h2 id="booking" className="eyebrow mb-4">
              Booking
            </h2>
            <dl className="space-y-3 text-sm">
              <Row
                label="Status"
                value={e.bookingStatus === "booked" ? "Booked" : unbooked ? "Unbooked" : e.bookingStatus === "not_needed" ? "Not needed" : "Pending"}
                tone={unbooked ? "alert" : undefined}
              />
              <Row label="Slot" value={e.bookedSlot ? formatIst(e.bookedSlot, "long") : "—"} />
              <Row label="Designer (assigned by Calendly)" value={designer?.name ?? (e.bookingStatus === "booked" ? "Host not mapped" : "—")} />
            </dl>
            {e.bookingStatus === "booked" && e.bookingProblem && <p className="mt-3 text-xs leading-relaxed text-clay">{e.bookingProblem}</p>}
            <div className="mt-5 flex flex-wrap gap-2">
              {e.calendlyEventUri && <ExtLink href={CALENDLY_EVENTS_URL}>Calendly bookings</ExtLink>}
              {hubspotContact && <ExtLink href={hubspotContact}>HubSpot contact</ExtLink>}
              {hubspotDeal && <ExtLink href={hubspotDeal}>HubSpot deal</ExtLink>}
              {e.hubspotContactId && !hubspotContact && <span className="text-xs text-ink/60">HubSpot contact {e.hubspotContactId}</span>}
            </div>
          </section>

          <section aria-labelledby="delivery">
            <h2 id="delivery" className="eyebrow mb-4">
              Delivery
            </h2>
            <dl className="space-y-3 text-sm">
              <Row
                label={e.telegramMessageId ? "Telegram" : "Email to front desk"}
                value={
                  e.notifiedAt
                    ? `Sent ${formatIst(e.notifiedAt)}`
                    : notifyEvent?.status === "blocked"
                      ? "Not sent: waiting on setup"
                      : notifyEvent?.status === "failed"
                        ? "Not sent: failed"
                        : "Not sent yet"
                }
              />
              {e.resendEmailId && <Row label="Resend id" value={e.resendEmailId} />}
              {e.telegramMessageId && <Row label="Telegram message" value={e.telegramMessageId} />}
              <Row label="Handoff time" value={duration(e.handoffMs)} />
              <Row label="Cost of this enquiry" value={inr(cost, 2)} />
            </dl>
            {notifyDetail?.subject && <p className="mt-3 text-xs leading-relaxed text-ink/60">Subject: {notifyDetail.subject}</p>}
            {notifyDetail?.fallback && <p className="mt-2 text-xs leading-relaxed text-clay">{notifyDetail.fallback} Emailed the front desk instead.</p>}
          </section>
        </aside>
      </div>
    </article>
  );
}

function StageRow({ stage, event, attempts }: { stage: Stage; event: PipelineEvent | null; attempts: number }) {
  return (
    <li>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium">{STAGE_LABEL[stage]}</span>
        <StatusDot status={event?.status ?? null} />
      </div>
      {event?.error && <p className={`mt-1 text-xs leading-relaxed ${event.status === "failed" ? "text-clay" : "text-ink/60"}`}>{event.error}</p>}
      {event && (
        <p className="mt-1 text-xs text-ink/40">
          {formatIst(event.at)}
          {attempts > 1 ? ` · ${attempts} attempts` : ""}
        </p>
      )}
    </li>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: "alert" }) {
  return (
    <div className="flex justify-between gap-4 border-b border-stone-2 pb-3">
      <dt className="text-ink/60">{label}</dt>
      <dd className={`text-right break-all ${tone === "alert" ? "font-medium text-alert" : ""}`}>{value}</dd>
    </div>
  );
}

function ExtLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center border border-ink/20 px-3 text-sm font-medium transition-colors hover:bg-ink hover:text-paper">
      {children} <span aria-hidden className="ml-1">↗</span>
    </a>
  );
}
