import Link from "next/link";
import { RANGE_PRESETS, type ResolvedRange } from "@/lib/range";

export function RangeSwitch({ range, basePath, extra = {} }: { range: ResolvedRange; basePath: string; extra?: Record<string, string> }) {
  const qs = (p: Record<string, string>) => `?${new URLSearchParams({ ...extra, ...p }).toString()}`;
  return (
    <div className="flex flex-col gap-3 sm:items-end">
      <div className="grid grid-cols-4 border border-ink/20 sm:flex" role="group" aria-label="Date range">
        {RANGE_PRESETS.map((p) => {
          const active = range.key === p.key;
          return (
            <Link
              key={p.key}
              href={`${basePath}${qs({ range: p.key })}`}
              aria-current={active ? "true" : undefined}
              className={`flex h-9 items-center justify-center px-1 text-xs font-medium whitespace-nowrap transition-colors sm:px-4 sm:text-sm ${active ? "bg-ink text-paper" : "text-ink/70 hover:bg-bone hover:text-ink"}`}
            >
              {p.label}
            </Link>
          );
        })}
      </div>
      <form method="get" action={basePath} className="flex flex-wrap items-center gap-2 text-sm text-ink/70">
        {Object.entries(extra).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <label className="sr-only" htmlFor="range-from">From</label>
        <input id="range-from" type="date" name="from" defaultValue={range.fromYmd} className="h-9 border border-ink/20 bg-paper px-2 text-ink" />
        <span aria-hidden>to</span>
        <label className="sr-only" htmlFor="range-to">To</label>
        <input id="range-to" type="date" name="to" defaultValue={range.toYmd} className="h-9 border border-ink/20 bg-paper px-2 text-ink" />
        <button className="h-9 border border-ink/20 px-3 font-medium text-ink transition-colors hover:bg-ink hover:text-paper">Apply</button>
      </form>
    </div>
  );
}
