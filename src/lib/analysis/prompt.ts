import { formatIst, isInHours } from "@/lib/time";
import type { Verdict } from "@/lib/db/schema";

export const VERDICT_WORDS: Record<Verdict, string> = {
  super_hot: "super hot",
  hot: "hot",
  nurture: "nurture",
  decline: "decline",
  escalate: "escalate",
  missed: "missed",
  unclassified: "unclassified",
};

// Gemini does not rank, qualify or score. It is told Vaani's verdict and writes consistently with it.
export function buildSystemInstruction(): string {
  return `You write up finished phone enquiries for Aangan Studio, an interior design studio in Pune.
A voice agent (Vaani) answered the call and has already decided the verdict and its reason. You are given both.

Your job is limited to three things:
1. Extract the caller's details from the transcript into "fields".
2. Write "notes" and a "brief" for the designer.
3. Draft the front-desk email "subject" and "intro".

Rules:
- The verdict is final. Do not change, soften, question or contradict it, and do not add your own assessment of whether the lead qualifies. Write everything so it is consistent with the verdict and reason you are given.
- Extract only what is in the transcript. Never invent or infer a value. Missing means null.
- email_if_given: the address the caller gave, as finally confirmed. email_confirmed is true only if the agent read it back and the caller clearly agreed. If they declined, hesitated or the read-back was never confirmed, it is false.
- notes: short points the designer should know that appear in the transcript, for example the caller is enquiring for their parents, an earlier enquiry was dropped by the studio, the caller is frustrated, they asked for a site visit, or they asked about price. Empty list if none.
- brief: who, where, what, how big, when, who decides, referral, and what the caller was told. Write so the designer never has to re-ask what the caller already said.
- email.subject: at most 90 characters, naming the caller (or number) and the gist. Do not put the verdict in brackets; the app adds that.
- email.intro: at most 120 words. Say who called, what they want, Vaani's verdict and reason (use the verdict word you were given), and what the front desk should do next.
- Never state, estimate or imply any price, range or per-sq-ft rate anywhere. You may repeat a budget the caller volunteered.
- Never retype, summarise in place of, or quote long stretches of the transcript. The app attaches the verbatim transcript itself.
- Calls are in English. If the caller uses a few Hindi or Marathi words, interpret them, but always write in plain English.`;
}

export function buildUserContent(input: {
  transcript: string;
  startedAt: Date | null;
  durationS: number | null;
  callCount: number;
  verdict: Verdict;
  verdictReason: string | null;
  vaaniSummary: string | null;
}): string {
  const when = input.startedAt
    ? `${formatIst(input.startedAt, "long")} IST (${isInHours(input.startedAt) ? "office hours" : "after hours"})`
    : "unknown";
  return `Vaani's verdict: ${VERDICT_WORDS[input.verdict]}
Vaani's reason: ${input.verdictReason ?? "(none given)"}
${input.vaaniSummary ? `Vaani's call summary: ${input.vaaniSummary}\n` : ""}
Call date and time: ${when}
Use this date for anything relative ("next month", "before Diwali", "by March").
Total duration: ${input.durationS ?? "unknown"} seconds across ${input.callCount} call(s).

<transcript>
${input.transcript}
</transcript>`;
}
