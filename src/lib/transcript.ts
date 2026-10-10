import { formatIst } from "@/lib/time";

export type Turn = { speaker: "agent" | "caller"; text: string };

// Vaani sends "[HH:MM:SS] AGENT: ...\n\n[HH:MM:SS] USER: ...". Fixtures use the same labels without times.
const LINE = /^\s*(?:\[\d{1,2}:\d{2}(?::\d{2})?\]\s*)?(AGENT|USER|ASSISTANT|BOT|CALLER|CUSTOMER)\s*:\s*(.*)$/i;

export function parseTranscript(raw: string | null | undefined): Turn[] {
  if (!raw) return [];
  const turns: Turn[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(LINE);
    if (m) {
      const role = m[1].toUpperCase();
      turns.push({ speaker: role === "USER" || role === "CALLER" || role === "CUSTOMER" ? "caller" : "agent", text: m[2].trim() });
    } else if (line.trim() && turns.length) {
      turns[turns.length - 1].text += ` ${line.trim()}`;
    }
  }
  return turns.filter((t) => t.text.length > 0);
}

/** A call "connected with no conversation": the caller never said anything meaningful. */
export function hasCallerSpeech(raw: string | null | undefined): boolean {
  return parseTranscript(raw).some((t) => t.speaker === "caller" && /\p{L}{2,}/u.test(t.text));
}

export function renderTurns(turns: Turn[]): string {
  return turns.map((t) => `${t.speaker === "agent" ? "Agent" : "Caller"}: ${t.text}`).join("\n");
}

export type CallPart = { startedAt: Date | null; durationS: number | null; transcript: string | null };

/** Redials merged into one enquiry are analysed as one conversation, in order. */
export function combineCalls(parts: CallPart[]): string {
  if (parts.length === 1) return renderTurns(parseTranscript(parts[0].transcript));
  return parts
    .map((p, i) => {
      const head = `--- Call ${i + 1} of ${parts.length}, started ${formatIst(p.startedAt, "time")} IST, ${p.durationS ?? "?"} s ---`;
      return `${head}\n${renderTurns(parseTranscript(p.transcript)) || "(no conversation)"}`;
    })
    .join("\n\n");
}
