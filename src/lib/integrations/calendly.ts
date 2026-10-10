// Calendly Scheduling API with a personal access token (Owner/Admin), on one round-robin team event type.
// Docs: developer.calendly.com/api-docs (create-event-invitee, list-event-type-available-times,
// get-scheduled-event). Calendly assigns the host; we read it from the scheduled event's memberships.
// Scopes: scheduled_events:write, availability:read, event_types:read, organizations:read, users:read.

const BASE = "https://api.calendly.com";

export const calendlyConfigured = () => Boolean(process.env.CALENDLY_PAT);

export class CalendlyError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
  }
}

export async function calendly<T>(method: string, path: string, body?: unknown, attempt = 1): Promise<T> {
  const token = process.env.CALENDLY_PAT;
  if (!token) throw new CalendlyError("CALENDLY_PAT is not set", null);
  const res = await fetch(path.startsWith("http") ? path : `${BASE}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  if (res.status === 429 && attempt < 3) {
    const reset = Number(res.headers.get("x-ratelimit-reset")) || 2 ** attempt;
    await new Promise((r) => setTimeout(r, Math.min(reset, 10) * 1000));
    return calendly(method, path, body, attempt + 1);
  }
  const json = (await res.json().catch(() => null)) as { message?: string; title?: string; details?: { message?: string }[] } | null;
  if (!res.ok) {
    const detail = json?.details?.map((d) => d.message).filter(Boolean).join("; ");
    throw new CalendlyError(`Calendly ${method} ${path.replace(BASE, "").split("?")[0]} ${res.status}: ${json?.message ?? json?.title ?? res.statusText}${detail ? ` (${detail})` : ""}`, res.status);
  }
  return json as T;
}

// Available times are cached briefly so a burst of calls (or the Vaani tool) doesn't hammer the API.
const cache = new Map<string, { at: number; slots: Date[] }>();
const CACHE_MS = 60_000;
const MAX_WINDOW_DAYS = 31; // documented maximum range per request

export async function availableTimes(eventTypeUri: string, from: Date, to: Date): Promise<Date[]> {
  const start = new Date(Math.max(from.getTime(), Date.now() + 60_000));
  const end = new Date(Math.min(to.getTime(), start.getTime() + MAX_WINDOW_DAYS * 86_400_000));
  if (end <= start) return [];
  const key = `${eventTypeUri}|${start.toISOString().slice(0, 13)}|${end.toISOString().slice(0, 13)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.slots.filter((s) => s > new Date());
  const q = new URLSearchParams({ event_type: eventTypeUri, start_time: start.toISOString(), end_time: end.toISOString() });
  const res = await calendly<{ collection: { status: string; start_time: string }[] }>("GET", `/event_type_available_times?${q}`);
  const slots = res.collection
    .filter((s) => s.status === "available")
    .map((s) => new Date(s.start_time))
    .sort((a, b) => a.getTime() - b.getTime());
  cache.set(key, { at: Date.now(), slots });
  return slots;
}

export function invalidateAvailability() {
  cache.clear();
}

export type Booking = { inviteeUri: string; eventUri: string; startTime: Date; hostUserUri: string | null; hostName: string | null };

/**
 * Book the invitee on the team event type, then read which host Calendly assigned. Round-robin event
 * types must not be sent a `location`. No text reminder number is sent: the app never messages callers.
 */
export async function bookInvitee(input: { eventTypeUri: string; start: Date; name: string; email: string }): Promise<Booking> {
  const created = await calendly<{ resource: { uri: string; event: string } }>("POST", "/invitees", {
    event_type: input.eventTypeUri,
    start_time: input.start.toISOString().replace(/\.\d{3}Z$/, "Z"),
    invitee: { name: input.name, email: input.email, timezone: "Asia/Kolkata" },
  });
  invalidateAvailability();
  const event = await calendly<{ resource: { start_time: string; event_memberships?: { user: string; user_name?: string }[] } }>(
    "GET",
    created.resource.event,
  );
  const host = event.resource.event_memberships?.[0] ?? null;
  return {
    inviteeUri: created.resource.uri,
    eventUri: created.resource.event,
    startTime: new Date(event.resource.start_time),
    hostUserUri: host?.user ?? null,
    hostName: host?.user_name ?? null,
  };
}

/** Calendly has no reschedule endpoint; a change is cancel + rebook. */
export async function cancelEvent(eventUri: string, reason: string) {
  await calendly("POST", `${eventUri.replace(BASE, "")}/cancellation`, { reason });
}
