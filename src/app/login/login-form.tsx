"use client";

import { useState } from "react";

export function LoginForm({ next }: { next?: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", { method: "POST", body: new FormData(e.currentTarget) });
      const body = (await res.json().catch(() => ({}))) as { next?: string; error?: string };
      if (!res.ok) {
        setError(body.error ?? "Could not sign in.");
        return;
      }
      window.location.assign(body.next ?? "/");
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-8" noValidate>
      {next && <input type="hidden" name="next" value={next} />}
      <label className="block">
        <span className="micro mb-3 block text-ink/60">Team password</span>
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
          autoFocus
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "login-error" : undefined}
          className="w-full border-0 border-b border-ink/20 bg-transparent px-0 py-3 text-lg outline-none transition-colors focus:border-brass"
        />
      </label>
      {error && (
        <p id="login-error" role="alert" className="text-sm text-clay">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="inline-flex h-11 w-full items-center justify-center bg-ink px-6 text-sm font-medium text-paper transition-colors hover:bg-ink/90 focus-visible:ring-2 focus-visible:ring-brass focus-visible:outline-none disabled:opacity-60"
      >
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
