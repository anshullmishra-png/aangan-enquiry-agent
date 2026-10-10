// HubSpot CRM v3 with a private app token. Neon stays the source of truth; HubSpot gets a copy.

const BASE = "https://api.hubapi.com";

export const hubspotConfigured = () => Boolean(process.env.HUBSPOT_PRIVATE_APP_TOKEN);

export class HubSpotError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(message);
  }
}

async function hs<T>(method: string, path: string, body?: unknown, attempt = 1): Promise<T> {
  const token = process.env.HUBSPOT_PRIVATE_APP_TOKEN;
  if (!token) throw new Error("HUBSPOT_PRIVATE_APP_TOKEN is not set");
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 429 && attempt < 4) {
    const wait = Number(res.headers.get("retry-after")) || 2 ** attempt;
    await new Promise((r) => setTimeout(r, Math.min(wait, 10) * 1000));
    return hs(method, path, body, attempt + 1);
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = (json as { message?: string } | null)?.message ?? res.statusText;
    throw new HubSpotError(`HubSpot ${method} ${path.split("?")[0]} ${res.status}: ${msg}`, res.status, json);
  }
  return json as T;
}

export type ContactProps = {
  phone: string;
  firstname?: string | null;
  aangan_verdict: string;
  /** Only when Vaani returns a score. */
  aangan_score?: number;
  aangan_source: "phone";
  aangan_summary: string;
  aangan_transcript_url: string;
};

const clean = (o: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => [k, String(v)]));

/** Upsert by phone: search, then update or create. A 409 on create carries the existing id. */
export async function upsertContactByPhone(props: ContactProps): Promise<string> {
  const found = await hs<{ results: { id: string }[] }>("POST", "/crm/v3/objects/contacts/search", {
    filterGroups: [{ filters: [{ propertyName: "phone", operator: "EQ", value: props.phone }] }],
    properties: ["phone"],
    limit: 1,
  });
  const properties = clean(props);
  if (found.results[0]) {
    await hs("PATCH", `/crm/v3/objects/contacts/${found.results[0].id}`, { properties });
    return found.results[0].id;
  }
  try {
    const created = await hs<{ id: string }>("POST", "/crm/v3/objects/contacts", { properties });
    return created.id;
  } catch (err) {
    if (err instanceof HubSpotError && err.status === 409) {
      const existing = String((err.body as { message?: string })?.message ?? "").match(/Existing ID:\s*(\d+)/)?.[1];
      if (existing) {
        await hs("PATCH", `/crm/v3/objects/contacts/${existing}`, { properties });
        return existing;
      }
    }
    throw err;
  }
}

export function dealConfig() {
  const pipeline = process.env.HUBSPOT_DEAL_PIPELINE_ID;
  const stage = process.env.HUBSPOT_DEAL_STAGE_ID;
  if (!pipeline || !stage) return null;
  return { pipeline, stage, owner: process.env.HUBSPOT_DEAL_OWNER_ID || null };
}

/** Deal for hot leads only, associated with the contact (HubSpot-defined deal→contact type 3). */
export async function createDeal(input: { name: string; contactId: string; summary: string }): Promise<string> {
  const cfg = dealConfig();
  if (!cfg) throw new Error("HUBSPOT_DEAL_PIPELINE_ID and HUBSPOT_DEAL_STAGE_ID are not set");
  const created = await hs<{ id: string }>("POST", "/crm/v3/objects/deals", {
    properties: clean({
      dealname: input.name,
      pipeline: cfg.pipeline,
      dealstage: cfg.stage,
      hubspot_owner_id: cfg.owner,
      description: input.summary,
    }),
    associations: [
      { to: { id: input.contactId }, types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 3 }] },
    ],
  });
  return created.id;
}

export function hubspotRecordUrl(kind: "contact" | "deal", id: string) {
  const portal = process.env.HUBSPOT_PORTAL_ID;
  if (!portal) return null;
  return `https://app.hubspot.com/contacts/${portal}/record/${kind === "contact" ? "0-1" : "0-3"}/${id}`;
}

export { hs as hubspotRequest };
