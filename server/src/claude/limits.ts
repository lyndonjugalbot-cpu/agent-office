/**
 * The Claude plan's limit (spec §6.2): which error texts mean it was reached, and when it resets.
 */

/**
 * Claude Code's limit messages: the spec's six plus "hit your limit", its generic form (P12). Matched ignoring case.
 * The last two are generic: see `isLimitText` (R16).
 */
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
/**
 * The work starts again this long after the reset (M1), so a clock a little ahead of Claude's does not meet the same
 * limit again, and with it a reset already past and the 30-minute fallback. The reset shown stays Claude's.
 */
export const RESET_GRACE_MS = 60_000;
/** A "resets 3pm" read less than this after 3pm is that reset, just passed (clock skew): not tomorrow's (R17). */
const JUST_PASSED_MS = 60 * 60_000;
/** A reset read from text further ahead than this is beyond the weekly window: not believed (R17). */
const TEXT_RESET_MAX_AHEAD_MS = 8 * 24 * 3_600_000;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// "resets 3:45pm (Europe/London)", "resets 9am", "resets Dec 12, 9am (America/New_York)".
const RESETS = /resets (?:([A-Z][a-z]{2}) (\d{1,2}), )?(\d{1,2})(?::(\d{2}))?\s*(am|pm)(?: \(([^)]+)\))?/i;
// "Claude AI usage limit reached|1796846400"
const TRAILING_EPOCH = /\|(\d+)\s*$/;
const RESET_MARKER = /\bresets\b/i;

const lower = (ps: readonly string[]): string[] => ps.map((p) => p.toLowerCase());
/** The phrases that name the plan's limit on their own. */
const SPECIFIC = lower(LIMIT_PHRASES.filter((p) => p.startsWith('hit your')));
/** "usage limit", "limit reached": a limit only with a reset marker or a rate_limit error code (R16). */
const GENERIC = lower(LIMIT_PHRASES.filter((p) => !p.startsWith('hit your')));

/**
 * Whether a run's error text is one of Claude Code's limit messages. The "hit your … limit" phrases count on their own.
 * The generic "usage limit" and "limit reached" count only when the text also carries a reset ("resets …" or a
 * trailing `|<epoch>`) or the run's error `code` is `rate_limit` (R16): an unrelated "… limit reached" would otherwise
 * make the task wait, and hold the queue, every 30 minutes for ever.
 */
export function isLimitText(text: string, code?: string | null): boolean {
  const t = text.toLowerCase();
  if (SPECIFIC.some((p) => t.includes(p))) return true;
  if (!GENERIC.some((p) => t.includes(p))) return false;
  return code === 'rate_limit' || RESET_MARKER.test(text) || TRAILING_EPOCH.test(text);
}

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

/**
 * The instant a wall-clock time in the zone names. The offset is checked again at the result, for DST. A time the
 * clocks skipped (spring forward) names the later instant: as the clock reads just after the gap (2:30 is 3:30).
 */
function instantOf(f: Intl.DateTimeFormat, w: Wall): number {
  const guess = Date.UTC(w.year, w.month, w.day, w.hour, w.minute);
  const toSecond = (ms: number) => ms - (((ms % 1000) + 1000) % 1000);
  const offsetAt = (ms: number) => wallMs(f, ms) - toSecond(ms);
  const before = offsetAt(guess);
  const first = guess - before;
  const after = offsetAt(first);
  if (after === before) return first;
  const second = guess - after;
  return offsetAt(second) === after ? second : Math.max(first, second);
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
    // No date: today at that time, or tomorrow when that is not after now. One that passed less than an hour ago is
    // the reset just gone (clock skew), so it names nothing: tomorrow's would wait a day for nothing (R17).
    const atToday = instantOf(f, { ...today, hour, minute });
    if (atToday > now.getTime()) return new Date(atToday);
    if (now.getTime() - atToday < JUST_PASSED_MS) return null;
    const tomorrow = new Date(Date.UTC(today.year, today.month, today.day + 1));
    const at = instantOf(f, { year: tomorrow.getUTCFullYear(), month: tomorrow.getUTCMonth(), day: tomorrow.getUTCDate(), hour, minute });
    return at > now.getTime() ? new Date(at) : null;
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
 * A time that is not in the future counts as missing, so a task never restarts straight into the limit (P10). So
 * does a text time more than 8 days ahead, beyond the weekly window (R17).
 */
export function limitResetAt(src: { resetsAt?: number | null; text?: string | null }, now: Date): Date {
  // In the future, and a time a Date can hold.
  const future = (ms: number): boolean => ms > now.getTime() && !Number.isNaN(new Date(ms).getTime());
  if (typeof src.resetsAt === 'number' && future(src.resetsAt * 1000)) return new Date(src.resetsAt * 1000);
  const text = src.text ?? '';
  const fromText = text ? resetFromText(text, now) : null;
  if (fromText && future(fromText.getTime()) && fromText.getTime() - now.getTime() <= TEXT_RESET_MAX_AHEAD_MS) return fromText;
  const epoch = TRAILING_EPOCH.exec(text);
  if (epoch && future(Number(epoch[1]) * 1000)) return new Date(Number(epoch[1]) * 1000);
  return new Date(now.getTime() + LIMIT_FALLBACK_MS);
}

// Codex: "Try again at 3:00 PM." Antigravity / Codex: "Try again in 2 hours", "Resets in 91h1m37s".
const AT_CLOCK = /try again at (\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i;
const IN_SPAN = /(?:try again|resets?) in ((?:\s*\d+\s*(?:days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)(?![a-z]),?(?:\s*and)?)+)/i;
const SPAN_PART = /(\d+)\s*(days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)(?![a-z])/gi;
const UNIT_MS: Record<string, number> = { d: 86_400_000, h: 3_600_000, m: 60_000, s: 1000 };

/**
 * When another provider's limit resets, from its own wording (Codex, Antigravity): "try again at H:MM AM/PM" (the
 * next such time on the server's clock, as Codex prints local time) or "in 2 hours" / "in 91h1m37s". Null when no
 * time is named or it is beyond the weekly window: then `limitResetAt`'s rules (and its 30-minute fallback) apply.
 */
export function otherResetAt(text: string, now: Date): Date | null {
  let at: Date | null = null;
  const clock = AT_CLOCK.exec(text);
  if (clock) {
    const hour = (Number(clock[1]) % 12) + (clock[3]!.toLowerCase() === 'pm' ? 12 : 0);
    const minute = clock[2] ? Number(clock[2]) : 0;
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute);
    if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
    at = d;
  } else {
    const span = IN_SPAN.exec(text);
    if (span) {
      let ms = 0;
      for (const m of span[1]!.matchAll(SPAN_PART)) ms += Number(m[1]) * UNIT_MS[m[2]!.charAt(0).toLowerCase()]!;
      if (ms > 0) at = new Date(now.getTime() + ms);
    }
  }
  if (!at || at.getTime() <= now.getTime() || at.getTime() - now.getTime() > TEXT_RESET_MAX_AHEAD_MS) return null;
  return at;
}
