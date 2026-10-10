import type { Metadata } from "next";
import Link from "next/link";
import { listEnquiries, type PipelineSummary } from "@/lib/enquiry-queries";
import { resolveRange } from "@/lib/range";
import { VERDICTS } from "@/lib/db/schema";
import { formatIst } from "@/lib/time";
import { RangeSwitch } from "@/components/range-switch";
import { EmptyState, ErrorPanel, SectionHeading, VERDICT_LABEL, VerdictBadge } from "@/components/ui";

export const metadata: Metadata = { title: "Enquiries" };
export const dynamic = "force-dynamic";

const PIPELINE: Record<PipelineSummary, { label: string; dot: string }> = {
  done: { label: "Done", dot: "bg-sage" },
  failed: { label: "Failed", dot: "bg-clay" },
  waiting: { label: "Waiting on setup", dot: "bg-brass" },
  running: { label: "Running", dot: "bg-stone" },
  pending: { label: "Queued", dot: "border border-stone-2" },
};

function PipelineChip({ s }: { s: PipelineSummary }) {
  return (
    <span className="inline-flex items-center gap-2 text-sm text-ink/70">
      <span aria-hidden className={`inline-block size-2 rounded-full ${PIPELINE[s].dot}`} />
      {PIPELINE[s].label}
    </span>
  );
}

export default async function EnquiriesPage({ searchParams }: PageProps<"/enquiries">) {
  const sp = await searchParams;
  const range = resolveRange(sp);
  const verdict = typeof sp.verdict === "string" ? sp.verdict : "";
  const q = typeof sp.q === "string" ? sp.q : "";
  const keep: Record<string, string> = {};
  if (verdict) keep.verdict = verdict;
  if (q) keep.q = q;
  const rangeParams: Record<string, string> = range.key === "custom" ? { from: range.fromYmd, to: range.toYmd } : { range: range.key };
  const filterHref = (v: string) => `/enquiries?${new URLSearchParams({ ...rangeParams, ...(q ? { q } : {}), ...(v ? { verdict: v } : {}) })}`;

  let rows: Awaited<ReturnType<typeof listEnquiries>> = [];
  let error: string | null = null;
  try {
    rows = await listEnquiries({ verdict, q, from: range.from, to: range.to });
  } catch (err) {
    error = err instanceof Error ? err.message : "unknown error";
  }

  return (
    <>
      <SectionHeading eyebrow="Enquiries" title={range.label}>
        <RangeSwitch range={range} basePath="/enquiries" extra={keep} />
      </SectionHeading>

      <div className="mb-8 flex flex-col gap-4 border-y border-stone-2 py-4 md:flex-row md:items-center md:justify-between">
        <nav aria-label="Filter by verdict" className="-mx-1 flex flex-wrap gap-1">
          {["", ...VERDICTS].map((v) => {
            const active = verdict === v;
            return (
              <Link
                key={v || "all"}
                href={filterHref(v)}
                aria-current={active ? "true" : undefined}
                className={`micro inline-flex h-8 items-center px-3 transition-colors ${active ? "bg-ink text-paper" : "text-ink/60 hover:bg-bone hover:text-ink"}`}
              >
                {v ? VERDICT_LABEL[v as keyof typeof VERDICT_LABEL] : "All"}
              </Link>
            );
          })}
        </nav>
        <form method="get" action="/enquiries" role="search" className="flex w-full items-center gap-2 md:w-80">
          {Object.entries({ ...rangeParams, ...(verdict ? { verdict } : {}) }).map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
          <label htmlFor="q" className="sr-only">
            Search by name, locality or number
          </label>
          <input
            id="q"
            name="q"
            defaultValue={q}
            placeholder="Search name, locality or number"
            className="h-9 w-full border-0 border-b border-ink/20 bg-transparent px-0 text-sm outline-none placeholder:text-ink/40 focus:border-brass"
          />
          <button className="h-9 border border-ink/20 px-3 text-sm font-medium transition-colors hover:bg-ink hover:text-paper">Search</button>
        </form>
      </div>

      {error ? (
        <ErrorPanel title="Enquiries could not be loaded." body={<>The database did not answer ({error}). Reload, or check /api/health.</>} />
      ) : rows.length === 0 ? (
        <EmptyState
          title={q || verdict ? "No enquiries match these filters." : "No enquiries in this period."}
          body={q || verdict ? "Try a wider date range, another verdict, or clear the search." : "Finished calls from Vaani show up here as soon as they are analysed."}
          action={q || verdict ? { href: `/enquiries?${new URLSearchParams(rangeParams)}`, label: "Clear filters" } : undefined}
        />
      ) : (
        <>
          <p className="mb-4 text-sm text-ink/60">
            {rows.length} {rows.length === 1 ? "enquiry" : "enquiries"}
          </p>
          {/* Desktop table */}
          <div className="hidden md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-ink/20">
                  {["Time", "Caller", "Locality", "Project", "Verdict", "Designer", "Pipeline"].map((h) => (
                    <th key={h} scope="col" className="micro py-3 pr-4 font-medium text-ink/60">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ enquiry: e, call: c, designerName, pipeline }) => (
                  <tr key={e.id} className="group border-b border-stone-2 transition-colors hover:bg-bone/60">
                    <td className="tabular py-4 pr-4 whitespace-nowrap text-ink/70">{formatIst(c.startedAt)}</td>
                    <td className="py-4 pr-4">
                      <Link href={`/enquiries/${e.id}`} className="font-medium underline-offset-4 group-hover:underline">
                        {e.fields?.name ?? c.fromNumber ?? "Unknown caller"}
                      </Link>
                    </td>
                    <td className="py-4 pr-4 text-ink/70">{e.fields?.locality ?? "—"}</td>
                    <td className="max-w-56 truncate py-4 pr-4 text-ink/70">{e.fields?.project_type ?? "—"}</td>
                    <td className="py-4 pr-4">
                      <VerdictBadge verdict={e.verdict} />
                    </td>
                    <td className="py-4 pr-4 text-ink/70">{designerName ?? "—"}</td>
                    <td className="py-4">
                      <PipelineChip s={pipeline} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* Phone list */}
          <ul className="border-t border-stone-2 md:hidden">
            {rows.map(({ enquiry: e, call: c, designerName, pipeline }) => (
              <li key={e.id} className="border-b border-stone-2">
                <Link href={`/enquiries/${e.id}`} className="block py-5 active:bg-bone">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{e.fields?.name ?? c.fromNumber ?? "Unknown caller"}</p>
                      <p className="mt-1 truncate text-sm text-ink/60">
                        {[e.fields?.locality, e.fields?.project_type].filter(Boolean).join(" · ") || "No details captured"}
                      </p>
                    </div>
                    <VerdictBadge verdict={e.verdict} />
                  </div>
                  <div className="mt-3 flex items-center justify-between text-sm text-ink/60">
                    <span className="tabular">{formatIst(c.startedAt)}</span>
                    <span className="flex items-center gap-3">
                      {designerName && <span>{designerName}</span>}
                      <PipelineChip s={pipeline} />
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
