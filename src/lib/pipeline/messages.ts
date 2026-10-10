import type { Enquiry } from "@/lib/db/schema";
import { CRITERIA_KEYS, CRITERIA_LABELS } from "@/lib/analysis/schema";
import { formatIst } from "@/lib/time";

// Everything here is built from schema-validated analysis fields only.

export const appBaseUrl = () => (process.env.APP_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
export const enquiryUrl = (id: string) => `${appBaseUrl()}/enquiries/${id}`;

const or = (v: string | number | null | undefined, fallback = "not given") => (v === null || v === undefined || v === "" ? fallback : String(v));

export function hotLeadMessage(e: Enquiry): string {
  const f = e.fields;
  const flags = e.flags?.length ? e.flags.join("; ") : "none";
  const slot = e.bookedSlot
    ? `${formatIst(e.bookedSlot, "long")} IST`
    : `to be confirmed${e.preferredSlot ? ` (caller said: ${e.preferredSlot})` : ""}`;
  return [
    `New hot lead: ${or(f?.name, "Name not given")}, ${or(f?.locality, "locality not given")}`,
    `${or(f?.project_type, "Project type not given")}, ~${or(f?.carpet_area, "?")} sq ft, ${or(f?.timeline, "timeline not given")}`,
    `Why it is hot: ${or(e.reason, "")}`,
    `Flags: ${flags}`,
    `Callback slot: ${slot}`,
    `Phone: ${or(f?.phone)}`,
    `Full details: ${enquiryUrl(e.id)}`,
  ].join("\n");
}

export function escalationMessage(e: Enquiry): string {
  const f = e.fields;
  return [
    `ESCALATION: needs a senior callback now`,
    `Caller: ${or(f?.name)}, ${or(f?.phone)}`,
    `What happened: ${or(e.reason, "")}`,
    e.flags?.length ? `Flags: ${e.flags.join("; ")}` : null,
    `Transcript: ${enquiryUrl(e.id)}`,
  ]
    .filter(Boolean)
    .join("\n");
}

const eightWords = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 8).join(" ");

export function frontDeskEmail(e: Enquiry): { subject: string; text: string } {
  const who = e.fields?.name ?? e.fields?.phone ?? "Unknown caller";
  const subject = `[${e.verdict}] ${who}: ${eightWords(e.headline ?? e.reason ?? "")}`;
  const rows = CRITERIA_KEYS.map((k) => {
    const c = e.criteria?.[k];
    return `${CRITERIA_LABELS[k].padEnd(20)} ${(c?.status ?? "-").padEnd(8)} ${c?.evidence ?? ""}`;
  });
  const text = [
    e.brief ?? "",
    "",
    `Verdict: ${e.verdict}. ${e.reason ?? ""}`,
    "",
    "Criteria",
    ...rows,
    "",
    e.flags?.length ? `Flags: ${e.flags.join("; ")}` : "Flags: none",
    `Phone: ${or(e.fields?.phone)}`,
    "",
    `Full details: ${enquiryUrl(e.id)}`,
  ].join("\n");
  return { subject, text };
}
