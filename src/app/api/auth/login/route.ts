import { NextResponse } from "next/server";
import { z } from "zod";
import {
  SESSION_COOKIE,
  SESSION_TTL_S,
  checkPassword,
  clearLoginFailures,
  createSessionToken,
  loginBlocked,
  noteLoginFailure,
} from "@/lib/auth";

const body = z.object({ password: z.string().min(1).max(200), next: z.string().optional() });

const clientIp = (req: Request) => req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";

export async function POST(req: Request) {
  const ip = clientIp(req);
  if (loginBlocked(ip)) {
    return NextResponse.json({ error: "Too many attempts. Try again in 15 minutes." }, { status: 429 });
  }
  const form = await req.formData().catch(() => null);
  const parsed = body.safeParse({ password: form?.get("password"), next: form?.get("next") ?? undefined });
  if (!parsed.success || !checkPassword(parsed.data.password)) {
    noteLoginFailure(ip);
    return NextResponse.json({ error: "That password is not right." }, { status: 401 });
  }
  clearLoginFailures(ip);
  const next = parsed.data.next?.startsWith("/") && !parsed.data.next.startsWith("//") ? parsed.data.next : "/";
  const res = NextResponse.json({ ok: true, next });
  res.cookies.set(SESSION_COOKIE, createSessionToken(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_S,
  });
  return res;
}
