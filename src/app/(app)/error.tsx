"use client";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" className="border border-clay/40 border-l-4 border-l-clay px-6 py-8">
      <p className="micro mb-2 text-clay">Something went wrong</p>
      <h1 className="font-serif text-2xl">This page could not be shown.</h1>
      <p className="mt-2 text-sm text-ink/70">{error.digest ? `Reference ${error.digest}. ` : ""}Try again, or check /api/health.</p>
      <button onClick={reset} className="mt-6 h-11 bg-ink px-6 text-sm font-medium text-paper transition-colors hover:bg-ink/90">
        Try again
      </button>
    </div>
  );
}
