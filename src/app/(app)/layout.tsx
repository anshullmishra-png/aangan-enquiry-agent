import Link from "next/link";
import { Wordmark } from "@/components/ui";
import { NavLinks } from "@/components/nav-links";
import { authEnabled } from "@/lib/auth";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-20 border-b border-brass/20 bg-paper/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link href="/" className="flex items-baseline gap-3" aria-label="aangan enquiry desk, home">
            <Wordmark />
            <span className="micro hidden text-brass sm:inline">Enquiry desk</span>
          </Link>
          <div className="flex items-center gap-8">
            <div className="hidden sm:block">
              <NavLinks />
            </div>
            {authEnabled() && (
              <form action="/api/auth/logout" method="post">
                <button className="h-9 border border-ink/20 px-4 text-sm font-medium transition-colors hover:bg-ink hover:text-paper">
                  Sign out
                </button>
              </form>
            )}
          </div>
        </div>
        <div className="border-t border-brass/10 px-4 py-3 sm:hidden">
          <NavLinks />
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-6 md:py-16">{children}</main>
      <footer className="bg-ink text-paper">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-8 text-xs text-paper/50 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span className="font-serif text-lg lowercase tracking-tight text-paper">aangan</span>
          <span>Internal tool. Times shown in IST. Office hours 10:00–19:00.</span>
        </div>
      </footer>
    </div>
  );
}
