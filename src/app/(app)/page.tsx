import type { Metadata } from "next";
import Link from "next/link";
import { dashboardMetrics, type DashboardMetrics } from "@/lib/metrics";
import { ensureFixedCosts } from "@/lib/costs";
import { resolveRange } from "@/lib/range";
import { usingLocalDb } from "@/lib/db";
import { VERDICTS } from "@/lib/db/schema";
import { duration, inr, pct } from "@/lib/format";
import { RangeSwitch } from "@/components/range-switch";
import { EmptyState, ErrorPanel, Notice, SectionHeading, VERDICT_LABEL } from "@/components/ui";

export const metadata: Metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

export default async function DashboardPage({ searchParams }: PageProps<"/">) {
  const range = resolveRange(await searchParams);
  let m: DashboardMetrics;
  try {
    await ensureFixedCosts();
    m = await dashboardMetrics(range);
  } catch (err) {
    return (
      <>
        <SectionHeading eyebrow="Dashboard" title={range.label} />
        <ErrorPanel
          title="The dashboard could not load its numbers."
          body={
            <>
              The database did not answer ({err instanceof Error ? err.message : "unknown error"}). Check <code>/api/health</code>, then reload.
            </>
          }
        />
      </>
    );
  }

  return (
    <>
      <SectionHeading eyebrow="Dashboard" title={range.label}>
        <RangeSwitch range={range} basePath="/" />
      </SectionHeading>

      {usingLocalDb() && (
        <div className="mb-8">
          <Notice>Running on the local development database. Set DATABASE_URL to use Neon.</Notice>
        </div>
      )}

      {m.calls.total === 0 && m.enquiries === 0 ? (
        <EmptyState
          title="No calls in this period."
          body="When Vaani finishes a call it appears here within seconds: answered calls, verdicts, handoff speed and what it all cost."
          action={{ href: "/enquiries", label: "See all enquiries" }}
        />
      ) : (
        <div className="space-y-16">
          <KpiRow m={m} />
          <div className="grid gap-16 lg:grid-cols-2 lg:gap-24">
            <VerdictSplit m={m} />
            <Costs m={m} />
          </div>
        </div>
      )}
    </>
  );
}

function Tile({ label, value, sub, href }: { label: string; value: string; sub?: React.ReactNode; href?: string }) {
  const inner = (
    <>
      <p className="micro mb-4 text-ink/60">{label}</p>
      <p className="tabular font-serif text-3xl leading-none tracking-tight md:text-5xl">{value}</p>
      {sub && <p className="mt-4 text-xs leading-relaxed text-ink/70 md:text-sm">{sub}</p>}
    </>
  );
  return href ? (
    <Link href={href} className="block bg-paper p-5 transition-colors hover:bg-bone md:p-8">
      {inner}
    </Link>
  ) : (
    <div className="bg-paper p-5 md:p-8">{inner}</div>
  );
}

function KpiRow({ m }: { m: DashboardMetrics }) {
  const superHot = m.verdicts.super_hot;
  const b = m.booking;
  return (
    <section aria-label="Key numbers" className="grid grid-cols-2 gap-px border border-stone-2 bg-stone-2 lg:grid-cols-4">
      <Tile
        label="Calls answered"
        value={String(m.calls.total)}
        sub={
          <>
            {m.calls.inHours} in hours · <span className="text-ink">{m.calls.afterHours} after hours</span>
          </>
        }
      />
      <Tile
        label="Super hot leads"
        value={String(superHot)}
        sub={`${pct(superHot, m.enquiries)} of ${m.enquiries} enquiries · ${m.verdicts.hot} hot`}
        href="/enquiries?verdict=super_hot"
      />
      <Tile
        label="Handoff speed (median)"
        value={duration(m.handoff.medianMs)}
        sub={
          m.handoff.superHotTotal
            ? `${m.handoff.superHotWithin5} of ${m.handoff.superHotTotal} super hot leads notified within 5 min`
            : "No super hot leads yet"
        }
      />
      <Tile
        label="Callbacks booked"
        value={String(b.booked)}
        sub={
          b.unbooked ? (
            <Link href="/enquiries?booking=unbooked" className="font-medium text-alert underline underline-offset-4">
              {b.unbooked} hot or super hot unbooked
            </Link>
          ) : b.bookable ? (
            "No unbooked hot leads"
          ) : undefined
        }
      />
    </section>
  );
}

function Bar({ label, value, max, display, href }: { label: string; value: number; max: number; display: string; href?: string }) {
  const width = max ? Math.max((value / max) * 100, value ? 1.5 : 0) : 0;
  const row = (
    <div className="grid grid-cols-[7rem_1fr_auto] items-center gap-4 py-3" title={`${label}: ${display}`}>
      <span className="text-sm font-medium">{label}</span>
      <span className="relative h-2 bg-bone" aria-hidden>
        <span className="absolute inset-y-0 left-0 bg-ink" style={{ width: `${width}%`, borderRadius: "0 4px 4px 0" }} />
      </span>
      <span className="tabular min-w-16 text-right text-sm text-ink/70">{display}</span>
    </div>
  );
  return href ? (
    <Link href={href} className="block border-b border-stone-2 transition-colors hover:bg-bone/60">
      {row}
    </Link>
  ) : (
    <div className="border-b border-stone-2">{row}</div>
  );
}

function VerdictSplit({ m }: { m: DashboardMetrics }) {
  const max = Math.max(...VERDICTS.map((v) => m.verdicts[v]));
  return (
    <section>
      <p className="eyebrow mb-3">Verdicts</p>
      <h2 className="mb-6 font-serif text-2xl leading-tight">Where the calls went</h2>
      <div className="border-t border-stone-2">
        {VERDICTS.map((v) => (
          <Bar
            key={v}
            label={VERDICT_LABEL[v]}
            value={m.verdicts[v]}
            max={max}
            display={`${m.verdicts[v]} · ${pct(m.verdicts[v], m.enquiries)}`}
            href={`/enquiries?verdict=${v}`}
          />
        ))}
      </div>
      {m.pending > 0 && <p className="mt-4 text-sm text-ink/60">{m.pending} enquiry still being analysed or waiting on a failed analysis.</p>}
    </section>
  );
}

function Costs({ m }: { m: DashboardMetrics }) {
  const c = m.cost;
  const max = Math.max(c.byKind.vaani, c.byKind.gemini, c.byKind.fixed);
  return (
    <section>
      <p className="eyebrow mb-3">Cost</p>
      <h2 className="mb-6 font-serif text-2xl leading-tight">What it cost to run</h2>
      <div className="grid grid-cols-3 gap-px border border-stone-2 bg-stone-2">
        {[
          ["Total", inr(c.total)],
          ["Per call", inr(c.perCall, 2)],
          ["Per super hot lead", inr(c.perSuperHot)],
        ].map(([label, value]) => (
          <div key={label} className="bg-paper p-4 md:p-6">
            <p className="micro mb-3 text-ink/60">{label}</p>
            <p className="tabular font-serif text-2xl tracking-tight md:text-3xl">{value}</p>
          </div>
        ))}
      </div>
      <div className="mt-6 border-t border-stone-2">
        <Bar label="Vaani calls" value={c.byKind.vaani} max={max} display={inr(c.byKind.vaani, 2)} />
        <Bar label="Gemini" value={c.byKind.gemini} max={max} display={inr(c.byKind.gemini, 2)} />
        <Bar label="Fixed" value={c.byKind.fixed} max={max} display={inr(c.byKind.fixed, 2)} />
      </div>
      {c.missingRates.length > 0 && (
        <div className="mt-6">
          <Notice>
            Costs are incomplete: {c.missingRates.join(", ")} {c.missingRates.length > 1 ? "are" : "is"} not set. See “Cost settings” in the README.
          </Notice>
        </div>
      )}
    </section>
  );
}
