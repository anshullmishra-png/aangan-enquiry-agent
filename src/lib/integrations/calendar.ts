import crypto from "node:crypto";
import { TZ, istParts } from "@/lib/time";
import type { SettingValue } from "@/lib/settings";

// Google Calendar through a service account (free). Each designer shares their calendar with the
// service account ("Make changes to events"), so events land directly on the designer's calendar.
// No attendees are added: the app never sends anything to a caller.

export const calendarConfigured = () =>
  Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL && process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY);

let cachedToken: { token: string; exp: number } | null = null;

async function accessToken(): Promise<string> {
  if (cachedToken && cachedToken.exp - 60 > Date.now() / 1000) return cachedToken.token;
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const key = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (!email || !key) throw new Error("Google service account is not configured");
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({
    iss: email,
    scope: "https://www.googleapis.com/auth/calendar",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  })}`;
  const signature = crypto.sign("RSA-SHA256", Buffer.from(unsigned), key).toString("base64url");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${signature}` }),
  });
  const json = (await res.json()) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !json.access_token) throw new Error(`Google token: ${json.error_description ?? res.status}`);
  cachedToken = { token: json.access_token, exp: now + (json.expires_in ?? 3600) };
  return json.access_token;
}

async function gcal<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`https://www.googleapis.com/calendar/v3${path}`, {
    method,
    headers: { authorization: `Bearer ${await accessToken()}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`Google Calendar ${res.status}: ${(json as { error?: { message?: string } })?.error?.message ?? "request failed"}`);
  return json as T;
}

export type Busy = { start: Date; end: Date };

export async function freeBusy(calendarId: string, from: Date, to: Date): Promise<Busy[]> {
  const res = await gcal<{ calendars: Record<string, { busy?: { start: string; end: string }[]; errors?: { reason: string }[] }> }>(
    "POST",
    "/freeBusy",
    { timeMin: from.toISOString(), timeMax: to.toISOString(), timeZone: TZ, items: [{ id: calendarId }] },
  );
  const cal = res.calendars[calendarId];
  if (cal?.errors?.length) throw new Error(`Calendar ${cal.errors.map((e) => e.reason).join(", ")}`);
  return (cal?.busy ?? []).map((b) => ({ start: new Date(b.start), end: new Date(b.end) }));
}

export async function createEvent(input: { calendarId: string; start: Date; end: Date; summary: string; description: string }) {
  const ev = await gcal<{ id: string; htmlLink?: string }>("POST", `/calendars/${encodeURIComponent(input.calendarId)}/events`, {
    summary: input.summary,
    description: input.description,
    start: { dateTime: input.start.toISOString(), timeZone: TZ },
    end: { dateTime: input.end.toISOString(), timeZone: TZ },
  });
  return { id: ev.id, url: ev.htmlLink ?? null };
}

const istDate = (y: number, m: number, d: number, h: number, min = 0) => new Date(Date.UTC(y, m - 1, d, h, min) - 330 * 60_000);

/** Valid consultation slots under the rules, earliest first, starting no earlier than `notBefore`. */
export function findSlots(rules: SettingValue<"consultation_rules">, horizonDays: number, busy: Busy[], notBefore: Date, now: Date, limit = 3): Date[] {
  const earliest = new Date(Math.max(notBefore.getTime(), now.getTime() + rules.min_notice_hours * 3_600_000));
  const horizon = now.getTime() + horizonDays * 86_400_000;
  const durMs = rules.duration_minutes * 60_000;
  const bufMs = rules.buffer_minutes * 60_000;
  const out: Date[] = [];
  const start = istParts(earliest);
  for (let dayOffset = 0; out.length < limit; dayOffset++) {
    const day = istDate(start.y, start.m, start.d + dayOffset, 0);
    if (day.getTime() > horizon) break;
    const p = istParts(day);
    const isoWeekday = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.wd) + 1;
    if (!rules.weekdays.includes(isoWeekday)) continue;
    for (let minutes = rules.start_hour * 60; minutes + rules.duration_minutes <= rules.end_hour * 60; minutes += 30) {
      const s = istDate(p.y, p.m, p.d, 0, minutes);
      if (s < earliest || s.getTime() + durMs > horizon) continue;
      const clash = busy.some((b) => s.getTime() - bufMs < b.end.getTime() && s.getTime() + durMs + bufMs > b.start.getTime());
      if (!clash) {
        out.push(s);
        if (out.length >= limit) break;
      }
    }
  }
  return out;
}
