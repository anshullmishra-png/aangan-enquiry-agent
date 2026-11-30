import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, authEnabled, verifySessionToken } from "@/lib/auth";

// Every page and API route needs the dashboard session, except the routes that carry their own
// secret (Vaani webhook, availability tool, cron), the login route and the health check.
const PUBLIC = [/^\/login$/, /^\/api\/auth\/login$/, /^\/api\/vaani\/webhook$/, /^\/api\/availability$/, /^\/api\/cron\//, /^\/api\/health$/];

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (!authEnabled()) {
    // No password set: everything is open, and the login page just goes to the dashboard.
    return pathname === "/login" ? NextResponse.redirect(new URL("/", req.url)) : NextResponse.next();
  }
  if (PUBLIC.some((r) => r.test(pathname))) return NextResponse.next();
  if (verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();

  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
