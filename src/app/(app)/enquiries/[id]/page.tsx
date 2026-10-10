import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getEnquiryDetail, latestByStage } from "@/lib/enquiry-queries";
import { CRITERIA_KEYS, CRITERIA_LABELS } from "@/lib/analysis/schema";
import { STAGES, type PipelineEvent, type Stage } from "@/lib/db/schema";
import { parseTranscript } from "@/lib/transcript";
import { formatIst, isInHours } from "@/lib/time";
import { duration, inr } from "@/lib/format";
import { hubspotRecordUrl } from "@/lib/integrations/hubspot";
import { ErrorPanel, Notice, StatusDot, VerdictBadge } from "@/components/ui";

export const metadata: Metadata = { title: "Enquiry" };
export const dynamic = "force-dynamic";

const STAGE_LABEL: Record<Stage, string> = {
  ingest: "Call received",
  analyse: "Gemini analysis",
  hubspot: "HubSpot",
  notify: "Notification",
  book: "Callback booking",
};

const CRITERION_STYLE = {
  pass: "text-sage border-sage",
  fail: "text-clay border-clay",
  unclear: "text-brass border-brass",
} as const;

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
  const unsentEmail = (notifyEvent?.detail as { email?: { to: string | null; subject: string; text: string } } | null)?.email;
  const hubspotContact = e.hubspotContactId ? hubspotRecordUrl("contact", e.hubspotContactId) : null;
  const hubspotDeal = e.hubspotDealId ? hubspotRecordUrl("deal", e.hubspotDealId) : null;
  const title = e.fields?.name ?? primary?.fromNumber ?? "Unknown caller";

  return (
    <article>
      <Link href="/enquiries" className="micro mb-8 inline-flex items-center gap-2 text-ink/60 transition-colors hover:text-ink">
        <span aria-hidden>←</span> All enquiries
      </Link>

      <header className="mb-12 border-b border-stone-2 pb-10">
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <VerdictBadge verdict={e.verdict} />
          {e.score != null && <span className="micro text-ink/60">Score {e.score}/100</span>}
          {e.pricingAsked && <span className="micro text-ink/60">· Asked about price</span>}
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
          {/* Verdict */}
          <section aria-labelledby="why">
            <p id="why" className="eyebrow mb-4">
              Why this verdict
            </p>
            {e.verdict ? (
              <p className="font-serif text-2xl leading-snug">{e.reason}</p>
            ) : (
              <p className="text-ink/70">Not analysed yet. See the pipeline on the right.</p>
            )}
          </section>

          {/* Criteria */}
          {e.criteria && (
            <section aria-labelledby="criteria">
              <h2 id="criteria" className="eyebrow mb-4">
                The five criteria
              </h2>
              <ul className="border-t border-stone-2">
                {CRITERIA_KEYS.map((k) => {
                  const c = e.criteria![k];
                  return (
                    <li key={k} className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 border-b border-stone-2 py-4 sm:grid-cols-[11rem_5.5rem_1fr]">
                      <span className="font-medium">{CRITERIA_LABELS[k]}</span>
                      <span className={`micro inline-flex h-6 w-fit items-center border px-2 ${CRITERION_STYLE[c.status]}`}>{c.status}</span>
                      <span className="col-span-2 text-sm leading-relaxed text-ink/70 sm:col-span-1">“{c.evidence}”</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* Flags */}
          {e.flags && (
            <section aria-labelledby="flags">
              <h2 id="flags" className="eyebrow mb-4">
                Flags for the designer
              </h2>
              {e.flags.length ? (
                <ul className="space-y-2">
                  {e.flags.map((f) => (
                    <li key={f} className="border-l-2 border-brass bg-bone/60 px-4 py-3 text-sm leading-relaxed">
                      {f}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink/60">None.</p>
              )}
            </section>
          )}

          {/* Brief */}
          {e.brief && (
            <section aria-labelledby="brief">
              <h2 id="brief" className="eyebrow mb-4">
                Designer brief
              </h2>
              <p className="max-w-prose leading-relaxed">{e.brief}</p>
            </section>
          )}

          {/* Caller fields */}
          <section aria-labelledby="caller">
            <h2 id="caller" className="eyebrow mb-4">
              Caller
            </h2>
            <dl className="grid grid-cols-1 border-t border-stone-2 sm:grid-cols-2">
              {(
                [
                  ["Name", e.fields?.name],
                  ["Phone", e.fields?.phone ?? primary?.fromNumber],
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
                  <dd className={value ? "text-sm leading-relaxed" : "text-sm text-ink/40"}>{value ?? "Not given"}</dd>
                </div>
              ))}
            </dl>
          </section>

          {/* Transcript */}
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
        </div>

        {/* Side rail */}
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
                <input type="checkbox" name="reanalyse" value="1" className="accent-ink" /> Also re-run the Gemini analysis
              </label>
            </form>
          </section>

          <section aria-labelledby="delivery">
            <h2 id="delivery" className="eyebrow mb-4">
              Delivery
            </h2>
            <dl className="space-y-3 text-sm">
              <Row label="Designer" value={designer?.name ?? (e.verdict === "hot" ? "Not assigned" : "—")} />
              <Row
                label={e.verdict === "hot" || e.verdict === "escalate" ? "Telegram" : "Email"}
                value={
                  e.notifiedAt
                    ? `Sent ${formatIst(e.notifiedAt)}${e.telegramMessageId ? ` · message ${e.telegramMessageId}` : ""}`
                    : notifyEvent?.status === "blocked"
                      ? "Not sent: waiting on setup"
                      : notifyEvent?.status === "failed"
                        ? "Not sent: failed"
                        : "Not sent yet"
                }
              />
              <Row label="Handoff time" value={duration(e.handoffMs)} />
              <Row label="Callback slot" value={e.bookedSlot ? `${formatIst(e.bookedSlot, "long")}` : "To be confirmed"} />
              <Row label="Cost of this enquiry" value={inr(cost, 2)} />
            </dl>
            <div className="mt-5 flex flex-wrap gap-2">
              {hubspotContact && <ExtLink href={hubspotContact}>HubSpot contact</ExtLink>}
              {hubspotDeal && <ExtLink href={hubspotDeal}>HubSpot deal</ExtLink>}
              {e.hubspotContactId && !hubspotContact && <span className="text-xs text-ink/60">HubSpot contact {e.hubspotContactId}</span>}
              {e.calendarEventUrl && <ExtLink href={e.calendarEventUrl}>Calendar event</ExtLink>}
            </div>
          </section>

          {unsentEmail && (
            <section aria-labelledby="unsent">
              <h2 id="unsent" className="eyebrow mb-4">
                Email (recorded, not sent)
              </h2>
              <div className="border border-stone-2 p-4 text-xs leading-relaxed">
                <p className="mb-2 font-medium">{unsentEmail.subject}</p>
                <pre className="font-sans whitespace-pre-wrap text-ink/70">{unsentEmail.text}</pre>
              </div>
            </section>
          )}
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

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 border-b border-stone-2 pb-3">
      <dt className="text-ink/60">{label}</dt>
      <dd className="text-right">{value}</dd>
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
