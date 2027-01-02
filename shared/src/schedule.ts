import { z } from 'zod';
import { WATCHED_FOLDER_MAX } from './constants.js';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/** When an automation starts, in the computer's local time. `hours` counts from midnight; day 0 is Sunday. */
export const Schedule = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('hours'),
    every: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(6), z.literal(8), z.literal(12)]),
  }),
  z.object({ kind: z.literal('daily'), time }),
  z.object({ kind: z.literal('weekdays'), time }),
  z.object({ kind: z.literal('weekly'), day: z.number().int().min(0).max(6), time }),
]);
export type Schedule = z.infer<typeof Schedule>;

export const FOLDER_MESSAGE = 'Use a folder inside the project, such as Inbox.';
/** Not hidden, not `.` or `..`, and nothing that could break a line where the name is shown. */
const folderPart = (part: string): boolean => part !== '' && !part.startsWith('.') && !/[\p{Cc}\u2028\u2029]/u.test(part);

/** A folder written from its project's folder, such as `Inbox` or `Clients/Inbox`. Links are checked where it is used. */
export const WatchedFolder = z
  .string()
  .transform((s) => s.trim().replace(/\\/g, '/').replace(/\/+$/, ''))
  .pipe(z.string().max(WATCHED_FOLDER_MAX).refine((s) => s.split('/').every(folderPart), FOLDER_MESSAGE));

/** Starts when files arrive in the folder. Its runs may go online only when `internet` is on (file triggers spec §8.1). */
export const FilesStart = z.object({ kind: z.literal('files'), folder: WatchedFolder, internet: z.boolean() });
export type FilesStart = z.infer<typeof FilesStart>;

/** Starts when a pull request is opened in the repo of the project's folder: the owner's own, or anyone's (GitHub trigger spec §5). */
export const PullRequestStart = z.object({ kind: z.literal('pull_request'), authors: z.enum(['mine', 'everyone']) });
export type PullRequestStart = z.infer<typeof PullRequestStart>;

/** What starts an automation. */
export const Start = z.discriminatedUnion('kind', [...Schedule.options, FilesStart, PullRequestStart]);
export type Start = z.infer<typeof Start>;

/** Starts at set times. The other kinds wait for something to happen. */
export const isTimed = (s: Start): s is Schedule => s.kind !== 'files' && s.kind !== 'pull_request';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The clock times the schedule has on a local day of the week, earliest first. */
function timesOn(s: Schedule, weekday: number): [hours: number, minutes: number][] {
  if (s.kind === 'hours') return Array.from({ length: 24 / s.every }, (_, i) => [i * s.every, 0]);
  if (s.kind === 'weekdays' && (weekday === 0 || weekday === 6)) return [];
  if (s.kind === 'weekly' && weekday !== s.day) return [];
  const [h, m] = s.time.split(':').map(Number) as [number, number];
  return [[h, m]];
}

/**
 * The first due time strictly after `after`. JavaScript's local dates handle daylight saving the way we want: a time
 * that doesn't exist that day moves forward by the gap, and a time that happens twice means the first one.
 */
export function nextRun(s: Schedule, after: Date): Date {
  // A weekly time that has just passed is exactly 7 days away, so 8 days always hold the answer.
  for (let i = 0; i <= 8; i++) {
    const day = new Date(after.getFullYear(), after.getMonth(), after.getDate() + i);
    for (const [h, m] of timesOn(s, day.getDay())) {
      const due = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
      if (due > after) return due;
    }
  }
  throw new Error('This schedule never runs.');
}

/** The schedule in words. `locale` only sets how the time is written. */
export function scheduleText(s: Schedule, locale?: string): string {
  if (s.kind === 'hours') return s.every === 1 ? 'Every hour' : `Every ${s.every} hours`;
  const [h, m] = s.time.split(':').map(Number) as [number, number];
  // A fixed winter date, so no clock change can move the time shown.
  const at = new Date(2026, 0, 1, h, m).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  const days = s.kind === 'daily' ? 'Every day' : s.kind === 'weekdays' ? 'Weekdays' : `${DAY_NAMES[s.day]}s`;
  return `${days} at ${at}`;
}

/** Any start in words. */
export function startText(s: Start, locale?: string): string {
  if (s.kind === 'files') return `When files arrive in ${s.folder}`;
  if (s.kind === 'pull_request') return s.authors === 'mine' ? 'When I open a pull request' : 'When anyone opens a pull request';
  return scheduleText(s, locale);
}

/** Runs on a day the schedule is active. */
export const runsPerDay = (s: Schedule): number => (s.kind === 'hours' ? 24 / s.every : 1);
