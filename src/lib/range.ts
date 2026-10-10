import { istDayStart, istMonthStart, istYmd } from "@/lib/time";

export const RANGE_PRESETS = [
  { key: "month", label: "This month" },
  { key: "last-month", label: "Last month" },
  { key: "7d", label: "7 days" },
  { key: "30d", label: "30 days" },
] as const;

export type ResolvedRange = { from: Date; to: Date; key: string; label: string; fromYmd: string; toYmd: string };

const DAY = 86_400_000;

/** Resolves ?range= or ?from=&to= (IST dates, inclusive) into a [from, to) window. Default: this month. */
export function resolveRange(sp: Record<string, string | string[] | undefined>, now = new Date()): ResolvedRange {
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const fromQ = one("from") ? istDayStart(one("from")!) : null;
  const toQ = one("to") ? istDayStart(one("to")!) : null;
  if (fromQ && toQ && toQ >= fromQ) {
    const to = new Date(toQ.getTime() + DAY);
    return { from: fromQ, to, key: "custom", label: `${one("from")} to ${one("to")}`, fromYmd: one("from")!, toYmd: one("to")! };
  }
  const key = one("range") ?? "month";
  const todayStart = istDayStart(istYmd(now))!;
  const tomorrow = new Date(todayStart.getTime() + DAY);
  let from: Date;
  let to = tomorrow;
  switch (key) {
    case "last-month": {
      to = istMonthStart(now);
      from = istMonthStart(new Date(to.getTime() - DAY));
      break;
    }
    case "7d":
      from = new Date(tomorrow.getTime() - 7 * DAY);
      break;
    case "30d":
      from = new Date(tomorrow.getTime() - 30 * DAY);
      break;
    default:
      from = istMonthStart(now);
  }
  const preset = RANGE_PRESETS.find((p) => p.key === key) ?? RANGE_PRESETS[0];
  return { from, to, key: preset.key, label: preset.label, fromYmd: istYmd(from), toYmd: istYmd(new Date(to.getTime() - DAY)) };
}
