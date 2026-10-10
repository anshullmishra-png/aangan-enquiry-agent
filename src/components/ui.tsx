import Link from "next/link";
import type { StageStatus, Verdict } from "@/lib/db/schema";

export function Wordmark({ size = "md", tone = "ink" }: { size?: "md" | "lg"; tone?: "ink" | "paper" }) {
  return (
    <span className={`inline-flex items-baseline gap-2 ${tone === "paper" ? "text-paper" : "text-ink"}`}>
      <span className={`font-serif lowercase tracking-tight ${size === "lg" ? "text-4xl" : "text-3xl"}`}>aangan</span>
      <span className="micro opacity-70">Studio</span>
    </span>
  );
}

const VERDICT_STYLE: Record<Verdict, string> = {
  super_hot: "bg-clay text-paper border-clay",
  hot: "bg-transparent text-clay border-clay",
  escalate: "bg-ink text-paper border-ink",
  nurture: "bg-transparent text-sage border-sage",
  decline: "bg-bone text-ink/70 border-stone-2",
  missed: "bg-transparent text-ink/60 border-stone-2 border-dashed",
  unclassified: "bg-transparent text-brass border-brass border-dashed",
};

export const VERDICT_LABEL: Record<Verdict, string> = {
  super_hot: "Super hot",
  hot: "Hot",
  nurture: "Nurture",
  decline: "Decline",
  escalate: "Escalate",
  missed: "Missed",
  unclassified: "Unclassified",
};

/** Red marker for a hot or super hot lead that could not be booked. */
export function UnbookedMarker() {
  return (
    <span className="micro inline-flex h-6 items-center gap-1.5 bg-alert px-2 text-paper">
      <span aria-hidden className="inline-block size-1.5 rounded-full bg-paper" />
      Unbooked
    </span>
  );
}

export function VerdictBadge({ verdict }: { verdict: Verdict | null }) {
  if (!verdict) return <span className="micro inline-flex h-6 items-center border border-stone-2 px-2 text-ink/50">Pending</span>;
  return (
    <span className={`micro inline-flex h-6 items-center border px-2 ${VERDICT_STYLE[verdict]}`}>{VERDICT_LABEL[verdict]}</span>
  );
}

const STATUS_STYLE: Record<StageStatus, { dot: string; label: string }> = {
  success: { dot: "bg-sage", label: "Done" },
  skipped: { dot: "bg-stone-2", label: "Skipped" },
  blocked: { dot: "bg-brass", label: "Waiting on setup" },
  failed: { dot: "bg-clay", label: "Failed" },
  started: { dot: "bg-stone", label: "Running" },
};

export function StatusDot({ status, withLabel = true }: { status: StageStatus | null; withLabel?: boolean }) {
  const s = status ? STATUS_STYLE[status] : { dot: "border border-stone-2 bg-transparent", label: "Not run" };
  return (
    <span className="inline-flex items-center gap-2 text-sm">
      <span aria-hidden className={`inline-block size-2 rounded-full ${s.dot}`} />
      {withLabel ? <span className="text-ink/70">{s.label}</span> : <span className="sr-only">{s.label}</span>}
    </span>
  );
}

export function SectionHeading({ eyebrow, title, children }: { eyebrow: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="eyebrow mb-3">{eyebrow}</p>
        <h1 className="font-serif text-3xl leading-tight tracking-tight md:text-4xl">{title}</h1>
      </div>
      {children}
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body: React.ReactNode; action?: { href: string; label: string } }) {
  return (
    <div className="border border-stone-2 bg-bone/50 px-6 py-14 text-center sm:px-12">
      <p className="eyebrow mb-4">Nothing here yet</p>
      <h2 className="font-serif text-2xl leading-tight">{title}</h2>
      <div className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-ink/70">{body}</div>
      {action && (
        <Link href={action.href} className="mt-8 inline-flex h-11 items-center border border-ink/20 px-6 text-sm font-medium transition-colors hover:bg-ink hover:text-paper">
          {action.label}
        </Link>
      )}
    </div>
  );
}

export function ErrorPanel({ title, body }: { title: string; body: React.ReactNode }) {
  return (
    <div role="alert" className="border border-clay/40 border-l-4 border-l-clay bg-paper px-6 py-6">
      <p className="micro mb-2 text-clay">Something went wrong</p>
      <h2 className="font-serif text-xl">{title}</h2>
      <div className="mt-2 text-sm leading-relaxed text-ink/70">{body}</div>
    </div>
  );
}

export function Notice({ children }: { children: React.ReactNode }) {
  return <div className="border border-brass/40 bg-bone/60 px-4 py-3 text-sm leading-relaxed text-ink/80">{children}</div>;
}
