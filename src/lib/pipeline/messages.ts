import type { Call, Designer, Enquiry } from "@/lib/db/schema";
import { VERDICT_WORDS } from "@/lib/analysis/prompt";
import { formatIst } from "@/lib/time";

// Everything a model wrote has passed the Zod schema before it gets here. The rest is built
// deterministically from stored data; the transcript is copied byte for byte from `calls.transcript`.

export const appBaseUrl = () => (process.env.APP_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
export const enquiryUrl = (id: string) => `${appBaseUrl()}/enquiries/${id}`;

const or = (v: string | number | null | undefined, fallback = "not given") =>
  v === null || v === undefined || v === "" ? fallback : String(v);

const slotText = (d: Date | null) => (d ? `${formatIst(d, "long")} IST` : null);

export function superHotTelegram(e: Enquiry): string {
  const f = e.fields;
  return [
    `New super hot lead: ${or(f?.name, "Name not given")}, ${or(f?.locality, "locality not given")}`,
    `${or(f?.project_type, "Project type not given")}, ~${or(f?.carpet_area, "?")} sq ft, ${or(f?.timeline, "timeline not given")}`,
    `Why it is super hot: ${or(e.verdictReason, "no reason given")}`,
    `Notes: ${e.notes?.length ? e.notes.join("; ") : "none"}`,
    `Callback slot: ${slotText(e.bookedSlot) ?? "to be confirmed"}`,
    `Phone: ${or(f?.phone)}`,
    `Full details: ${enquiryUrl(e.id)}`,
  ].join("\n");
}

export function escalationTelegram(e: Enquiry): string {
  const f = e.fields;
  return [
    `ESCALATION: needs a senior callback now`,
    `Caller: ${or(f?.name)}, ${or(f?.phone)}`,
    `Vaani's reason: ${or(e.verdictReason, "none given")}`,
    e.notes?.length ? `Notes: ${e.notes.join("; ")}` : null,
    `Transcript: ${enquiryUrl(e.id)}`,
  ]
    .filter(Boolean)
    .join("\n");
}

export type FrontDeskEmail = { subject: string; text: string; html: string; transcripts: string[] };

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * The front-desk email. Subject `[{verdict}] {subject}`, or `[UNBOOKED] {subject}` for a hot or super
 * hot lead that could not be booked. Body: Gemini's intro, caller fields, Vaani's verdict and reason,
 * notes, booking, dashboard link, and every call's transcript verbatim.
 */
export function frontDeskEmail(input: { enquiry: Enquiry; calls: Call[]; designer: Designer | null; unbooked: boolean }): FrontDeskEmail {
  const { enquiry: e, calls, designer, unbooked } = input;
  const f = e.fields;
  const draft = e.emailDraft;
  const fallbackSubject = `${f?.name ?? f?.phone ?? calls[0]?.fromNumber ?? "Unknown caller"}: ${e.verdict ?? "enquiry"}`;
  const subject = `[${unbooked ? "UNBOOKED" : (e.verdict ?? "unclassified")}] ${draft?.subject ?? fallbackSubject}`;

  const fieldRows: [string, string][] = [
    ["Name", or(f?.name)],
    ["Phone", or(f?.phone ?? calls[0]?.fromNumber)],
    ["Email", f?.email_if_given ? `${f.email_if_given}${f.email_confirmed ? " (confirmed on the call)" : " (NOT confirmed)"}` : "not given"],
    ["Locality", or(f?.locality)],
    ["Project type", or(f?.project_type)],
    ["Scope", or(f?.scope)],
    ["Carpet area", f?.carpet_area != null ? `${f.carpet_area} sq ft` : "not given"],
    ["Timeline", or(f?.timeline)],
    ["Budget (volunteered)", or(f?.budget_if_volunteered)],
    ["Decision-maker", or(f?.decision_maker)],
    ["Referral", or(f?.referral)],
    ["Preferred time", or(e.preferredSlot)],
  ];

  const booking = unbooked
    ? `NOT BOOKED. ${e.bookingProblem ?? "The booking could not be made."} Please call the caller and book the consultation by hand.`
    : e.bookingStatus === "booked"
      ? `Booked: ${slotText(e.bookedSlot) ?? "time not recorded"}${designer ? ` with ${designer.name}` : ""}.`
      : null;

  const transcripts = calls.map((c) => c.transcript ?? "");
  const transcriptHeading = (i: number, c: Call) =>
    calls.length > 1 ? `Call ${i + 1} of ${calls.length}, ${formatIst(c.startedAt)} IST` : `Call, ${formatIst(c.startedAt)} IST`;

  const text = [
    draft?.intro ?? "",
    "",
    booking ? `${booking}\n` : null,
    `Vaani's verdict: ${e.verdict ? VERDICT_WORDS[e.verdict] : "none"}`,
    `Vaani's reason: ${or(e.verdictReason, "none given")}`,
    "",
    ...fieldRows.map(([k, v]) => `${k}: ${v}`),
    "",
    `Notes: ${e.notes?.length ? "" : "none"}`,
    ...(e.notes ?? []).map((n) => `- ${n}`),
    "",
    `Full details: ${enquiryUrl(e.id)}`,
    "",
    "----- Transcript (verbatim) -----",
    ...calls.flatMap((c, i) => ["", transcriptHeading(i, c), transcripts[i] || "(no conversation)"]),
  ]
    .filter((l) => l !== null)
    .join("\n");

  const html = `<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;color:#1c1a17;background:#fbf8f3;padding:24px">
<div style="max-width:640px;margin:0 auto">
<p style="font-size:15px;line-height:1.6">${escapeHtml(draft?.intro ?? "")}</p>
${booking ? `<p style="font-size:15px;line-height:1.6;padding:12px 16px;${unbooked ? "background:#b4583b;color:#fbf8f3" : "background:#f3ece1"}"><strong>${escapeHtml(booking)}</strong></p>` : ""}
<p style="font-size:14px"><strong>Vaani's verdict:</strong> ${escapeHtml(e.verdict ? VERDICT_WORDS[e.verdict] : "none")}<br><strong>Vaani's reason:</strong> ${escapeHtml(or(e.verdictReason, "none given"))}</p>
<table style="border-collapse:collapse;font-size:14px;width:100%">${fieldRows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 12px 6px 0;border-bottom:1px solid #c7bca9;color:#9a8f7e;white-space:nowrap;vertical-align:top">${escapeHtml(k)}</td><td style="padding:6px 0;border-bottom:1px solid #c7bca9">${escapeHtml(v)}</td></tr>`,
    )
    .join("")}</table>
<p style="font-size:14px"><strong>Notes:</strong> ${e.notes?.length ? "" : "none"}</p>${e.notes?.length ? `<ul style="font-size:14px">${e.notes.map((n) => `<li>${escapeHtml(n)}</li>`).join("")}</ul>` : ""}
<p style="font-size:14px"><a href="${escapeHtml(enquiryUrl(e.id))}" style="color:#1c1a17">Open the enquiry on the dashboard</a></p>
<h3 style="font-size:14px;margin-top:32px">Transcript (verbatim)</h3>
${calls
  .map(
    (c, i) =>
      `<p style="font-size:12px;color:#9a8f7e">${escapeHtml(transcriptHeading(i, c))}</p><pre style="white-space:pre-wrap;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5">${escapeHtml(transcripts[i] || "(no conversation)")}</pre>`,
  )
  .join("\n")}
</div></body></html>`;

  return { subject, text, html, transcripts };
}
