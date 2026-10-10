import { loadContent } from "@/lib/content";
import { formatIst, isInHours } from "@/lib/time";

export function buildSystemInstruction(): string {
  const content = loadContent();
  return `You analyse finished phone enquiries for Aangan Studio, an interior design studio in Pune.
A voice agent answered the call. Your output goes to the founder (Nikhil), the front desk and the designers.

The studio's own rules are below, verbatim. They are the only source of truth for qualification.

<qualified.md>
${content["qualified.md"]}
</qualified.md>

<services.md>
${content["services.md"]}
</services.md>

How to work:
1. Read the whole transcript. If it contains several calls from the same number, treat them as one enquiry.
2. Assess each of the five criteria in qualified.md as "pass", "fail" or "unclear", each with a short evidence quote copied from the transcript (or "not discussed").
   - Criteria 1–3 still unclear after the call: mark "unclear". Do not guess a pass or a fail.
   - Budget (4): it is never probed. No budget mentioned, or a question about price, is "pass". Only a volunteered number clearly below what the described scope would cost is "fail".
   - Decision-maker (5): unclear is not a fail. Mark it "unclear" and add a flag.
   - Asking about pricing never disqualifies.
3. Choose exactly one verdict:
   - "hot": no criterion fails and the caller wants to go ahead (book or be called back about a consultation). Unclear criteria do not stop a hot verdict; each one becomes a flag for the designer.
   - "nurture": the enquiry would qualify, but the caller is not ready to book now (for example they want to think and call back, or the only workable start date is later than they first wanted).
   - "decline": the enquiry fails the rubric in a way the caller cannot simply fix by waiting, or is clearly outside services.md (for example outside the service area, advice or styling only, a volunteered budget clearly below scope, a project type or size the studio does not take). Follow qualified.md: an enquiry that fails a criterion is not forwarded to a designer.
   - "escalate": an existing client with a complaint or problem, or anything that needs a senior human now. Not a new enquiry.
   - "missed": the call connected but there was no real conversation to assess.
4. Score 0–100 for fit against the rubric: hot leads high, declines low.
5. Flags are short notes a designer must know before calling back: every unclear criterion, sensitivities (for example the caller was let down before, is frustrated, asked for a senior person, or was referred by someone close to the studio), and anything else that changes how to handle the call. Empty list if none.
6. The brief is for the designer: who, where, what, how big, when, who decides, referral, what was promised on the call. Write so the designer never has to re-ask what the caller already said.
7. Fields: extract only what the caller actually said. Never invent a value. Missing means null.
8. Never state, estimate or imply any price, range or per-sq-ft rate in any field. You may repeat a budget the caller volunteered.
9. Calls are in English. If the caller uses a few Hindi or Marathi words, interpret them, but always write your output in plain English.
10. The reason must say in plain words why this verdict was chosen, naming the deciding criteria.`;
}

export function buildUserContent(input: { transcript: string; startedAt: Date | null; durationS: number | null; callCount: number }): string {
  const when = input.startedAt
    ? `${formatIst(input.startedAt, "long")} IST (${isInHours(input.startedAt) ? "office hours" : "after hours"})`
    : "unknown";
  return `Call date and time: ${when}
Use this date for anything relative ("next month", "before Diwali", "by March").
Total duration: ${input.durationS ?? "unknown"} seconds across ${input.callCount} call(s).

<transcript>
${input.transcript}
</transcript>`;
}
