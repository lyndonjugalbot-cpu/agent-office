/**
 * The Claude plan's limit (spec §6.2): which error texts mean it was reached, and when it resets.
 */

/** Claude Code's limit messages: the spec's six plus "hit your limit", its generic form (P12). Matched ignoring case. */
export const LIMIT_PHRASES = [
  'hit your session limit',
  'hit your weekly limit',
  'hit your Opus limit',
  'hit your Sonnet limit',
  'hit your limit',
  'usage limit',
  'limit reached',
] as const;

/** How long to wait when no reset time is known (or the one given is not in the future). */
export const LIMIT_FALLBACK_MS = 30 * 60_000;

const PHRASES_LOWER = LIMIT_PHRASES.map((p) => p.toLowerCase());

export function isLimitText(text: string): boolean {
  const t = text.toLowerCase();
  return PHRASES_LOWER.some((p) => t.includes(p));
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// "resets 3:45pm (Europe/London)", "resets 9am", "resets Dec 12, 9am (America/New_York)".
const RESETS = /resets (?:([A-Z][a-z]{2}) (\d{1,2}), )?(\d{1,2})(?::(\d{2}))?\s*(am|pm)(?: \(([^)]+)\))?/i;
// "Claude AI usage limit reached|1796846400"
const TRAILING_EPOCH = /\|(\d+)\s*$/;

/** A wall-clock reading in some zone. `month` is 0-based. */
interface Wall { year: number; month: number; day: number; hour: number; minute: number }

/** The zone's formatter, or null when the zone is unknown (then the server's own zone is used, P10). */
function formatterFor(timeZone: string | undefined): Intl.DateTimeFormat | null {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    });
  } catch {
    return null;
  }
}

/** The zone's clock at `ms`, as if that clock were UTC: its offset is `wallMs - ms`. */
function wallMs(f: Intl.DateTimeFormat, ms: number): number {
  const parts: Record<string, number> = {};
  for (const p of f.formatToParts(new Date(ms))) if (p.type !== 'literal') parts[p.type] = Number(p.value);
  return Date.UTC(parts.year!, parts.month! - 1, parts.day!, parts.hour!, parts.minute!, parts.second!);
}

function wallAt(f: Intl.DateTimeFormat, ms: number): Wall {
  const w = new Date(wallMs(f, ms));
  return { year: w.getUTCFullYear(), month: w.getUTCMonth(), day: w.getUTCDate(), hour: w.getUTCHours(), minute: w.getUTCMinutes() };
}

/** The instant a wall-clock time in the zone names. The offset is checked again at the result, for DST. */
function instantOf(f: Intl.DateTimeFormat, w: Wall): number {
  const guess = Date.UTC(w.year, w.month, w.day, w.hour, w.minute);
  const second = (ms: number) => ms - (((ms % 1000) + 1000) % 1000);
  const offsetAt = (ms: number) => wallMs(f, ms) - second(ms);
  const before = offsetAt(guess);
  const first = guess - before;
  const after = offsetAt(first);
  return after === before ? first : guess - after;
}

/** The reset a "resets …" text names: the next such time after `now`, or null when it names none. */
function resetFromText(text: string, now: Date): Date | null {
  const m = RESETS.exec(text);
  if (!m) return null;
  const [, monthName, dayText, hourText, minuteText, ampm, zone] = m;
  const hour12 = Number(hourText);
  const minute = minuteText === undefined ? 0 : Number(minuteText);
  if (hour12 < 1 || hour12 > 12 || minute > 59) return null;
  const hour = (hour12 % 12) + (ampm!.toLowerCase() === 'pm' ? 12 : 0);
  const f = formatterFor(zone) ?? formatterFor(undefined)!;
  const today = wallAt(f, now.getTime());

  if (monthName === undefined) {
    // No date: today at that time, or tomorrow when that is not after now.
    const tomorrow = new Date(Date.UTC(today.year, today.month, today.day + 1));
    for (const d of [today, { year: tomorrow.getUTCFullYear(), month: tomorrow.getUTCMonth(), day: tomorrow.getUTCDate() }]) {
      const at = instantOf(f, { year: d.year, month: d.month, day: d.day, hour, minute });
      if (at > now.getTime()) return new Date(at);
    }
    return null;
  }
  const month = MONTHS.indexOf(monthName.toLowerCase());
  const day = Number(dayText);
  if (month < 0) return null;
  // That date in this year, or next year when it is not after now. A date that does not exist names nothing.
  for (const year of [today.year, today.year + 1]) {
    if (new Date(Date.UTC(year, month, day)).getUTCDate() !== day) return null;
    const at = instantOf(f, { year, month, day, hour, minute });
    if (at > now.getTime()) return new Date(at);
  }
  return null;
}

/**
 * When the limit resets: the event's `resetsAt` (epoch seconds) if it is in the future, else the time a "resets …"
 * text names, else a trailing `|<epoch seconds>` in the text if that is in the future, else 30 minutes from now.
 * A time that is not in the future counts as missing, so a task never restarts straight into the limit (P10).
 */
export function limitResetAt(src: { resetsAt?: number | null; text?: string | null }, now: Date): Date {
  // In the future, and a time a Date can hold.
  const future = (ms: number): boolean => ms > now.getTime() && !Number.isNaN(new Date(ms).getTime());
  if (typeof src.resetsAt === 'number' && future(src.resetsAt * 1000)) return new Date(src.resetsAt * 1000);
  const text = src.text ?? '';
  const fromText = text ? resetFromText(text, now) : null;
  if (fromText && future(fromText.getTime())) return fromText;
  const epoch = TRAILING_EPOCH.exec(text);
  if (epoch && future(Number(epoch[1]) * 1000)) return new Date(Number(epoch[1]) * 1000);
  return new Date(now.getTime() + LIMIT_FALLBACK_MS);
}
