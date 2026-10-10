"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Dashboard" },
  { href: "/enquiries", label: "Enquiries" },
];

export function NavLinks() {
  const path = usePathname();
  return (
    <nav className="flex items-center gap-5 sm:gap-8">
      {LINKS.map((l) => {
        const active = l.href === "/" ? path === "/" : path.startsWith(l.href);
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active ? "page" : undefined}
            className={`group relative text-sm font-medium transition-colors ${active ? "text-ink" : "text-ink/70 hover:text-ink"}`}
          >
            {l.label}
            <span className={`absolute -bottom-1 left-0 h-px bg-brass transition-all duration-300 ${active ? "w-full" : "w-0 group-hover:w-full"}`} />
          </Link>
        );
      })}
    </nav>
  );
}
