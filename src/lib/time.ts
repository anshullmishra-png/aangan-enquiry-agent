export const TZ = "Asia/Kolkata";
export const OFFICE_OPEN_HOUR = 10;
export const OFFICE_CLOSE_HOUR = 19;

const parts = (d: Date) => {
  const p = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    weekday: "short",
  }).formatToParts(d);
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return { y: +get("year"), m: +get("month"), d: +get("day"), h: +get("hour"), min: +get("minute"), wd: get("weekday") };
};

/** In-hours means 10:00 to 19:00 IST. */
export function isInHours(d: Date): boolean {
  const { h } = parts(d);
  return h >= OFFICE_OPEN_HOUR && h < OFFICE_CLOSE_HOUR;
}

export function formatIst(d: Date | null | undefined, style: "datetime" | "date" | "time" | "long" = "datetime"): string {
  if (!d) return "—";
  const opts: Intl.DateTimeFormatOptions =
    style === "date"
      ? { day: "numeric", month: "short", year: "numeric" }
      : style === "time"
        ? { hour: "numeric", minute: "2-digit", hour12: true }
        : style === "long"
          ? { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }
          : { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true };
  return new Intl.DateTimeFormat("en-IN", { timeZone: TZ, ...opts }).format(d);
}

/** Start of the IST calendar month containing `d`, as a UTC Date. */
export function istMonthStart(d: Date): Date {
  const { y, m } = parts(d);
  return new Date(Date.UTC(y, m - 1, 1, 0, 0) - 330 * 60_000);
}

/** Parse a YYYY-MM-DD as the start of that IST day. */
export function istDayStart(ymd: string): Date | null {
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]) - 330 * 60_000);
}

export function istYmd(d: Date): string {
  const { y, m, d: day } = parts(d);
  return `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function istParts(d: Date) {
  return parts(d);
}
