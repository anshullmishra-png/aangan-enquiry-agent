import crypto from "node:crypto";

// One shared dashboard password. The session cookie is `<expiry>.<hmac>` signed with SESSION_SECRET.

export const SESSION_COOKIE = "aangan_session";

/** The dashboard is open when DASHBOARD_PASSWORD is empty (decided 2026-11-30 for the demo). Set it to turn sign-in back on. */
export const authEnabled = () => Boolean(process.env.DASHBOARD_PASSWORD);
export const SESSION_TTL_S = 7 * 24 * 3600;

const secret = () => {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET must be set (32+ characters)");
  return s;
};

const sign = (payload: string) => crypto.createHmac("sha256", secret()).update(payload).digest("base64url");

export function safeEqual(a: string, b: string): boolean {
  // Hash first so lengths match and timing does not leak the length.
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export function checkPassword(candidate: string): boolean {
  const expected = process.env.DASHBOARD_PASSWORD;
  if (!expected) return false;
  return safeEqual(candidate, expected);
}

export function createSessionToken(now = Date.now()): string {
  const exp = String(Math.floor(now / 1000) + SESSION_TTL_S);
  return `${exp}.${sign(exp)}`;
}

export function verifySessionToken(token: string | undefined, now = Date.now()): boolean {
  if (!token) return false;
  const [exp, sig] = token.split(".");
  if (!exp || !sig || !/^\d+$/.test(exp)) return false;
  if (Number(exp) < now / 1000) return false;
  try {
    return safeEqual(sig, sign(exp));
  } catch {
    return false;
  }
}

/** Shared-secret check for machine routes (availability tool, cron). Accepts Bearer or x-api-key. */
export function checkBearer(req: Request, envVar: string): boolean {
  const expected = process.env[envVar];
  if (!expected) return false;
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : (req.headers.get("x-api-key") ?? "");
  return token.length > 0 && safeEqual(token, expected);
}

// Basic login rate limit: 5 failures per IP per 15 minutes. In-memory, so per server instance; it
// slows guessing without adding infrastructure.
const failures = new Map<string, { count: number; resetAt: number }>();
const WINDOW_MS = 15 * 60_000;
const MAX_FAILURES = 5;

export function loginBlocked(ip: string, now = Date.now()): boolean {
  const f = failures.get(ip);
  return Boolean(f && f.resetAt > now && f.count >= MAX_FAILURES);
}

export function noteLoginFailure(ip: string, now = Date.now()) {
  const f = failures.get(ip);
  if (!f || f.resetAt <= now) failures.set(ip, { count: 1, resetAt: now + WINDOW_MS });
  else f.count++;
}

export function clearLoginFailures(ip: string) {
  failures.delete(ip);
}
