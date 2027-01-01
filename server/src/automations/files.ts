/**
 * The rules for files that start an automation (file triggers spec §5, §6, §8.3). Nothing here reads the folder or the
 * store: the folder's files and the automation's records of them go in, and a decision comes out.
 */
import { RUN_FILE_NAMES_MAX, RUN_FILES_MAX } from '@agent-office/shared';
import type { AutomationFileRow, AutomationRunRow } from '../store/types.js';
import type { FolderFile } from './watched-folder.js';

/** How long a settled file waits for the rest of its drop: one endless download can't hold up the others forever. */
export const FILES_WAIT_MS = 10 * 60_000;

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const bySeen = (a: AutomationFileRow, b: AutomationFileRow): number => byText(a.firstSeenAt, b.firstSeenAt) || byText(a.name, b.name);
const same = (row: AutomationFileRow, f: FolderFile): boolean => row.size === f.size && row.modifiedMs === f.modifiedMs;

/**
 * What changed since the last look. `changed` and `still` are waiting files only: one that was handled stays handled,
 * whatever happens to it, until it leaves the folder.
 */
export function compare(seen: AutomationFileRow[], found: FolderFile[]): {
  gone: string[]; added: FolderFile[]; changed: FolderFile[]; still: AutomationFileRow[];
} {
  const now = new Map(found.map((f) => [f.name, f]));
  const known = new Set(seen.map((r) => r.name));
  const waiting = seen.filter((r) => !r.handled && now.has(r.name));
  return {
    gone: seen.filter((r) => !now.has(r.name)).map((r) => r.name),
    added: found.filter((f) => !known.has(f.name)),
    changed: waiting.filter((r) => !same(r, now.get(r.name)!)).map((r) => now.get(r.name)!),
    still: waiting.filter((r) => same(r, now.get(r.name)!)),
  };
}

/**
 * The files to start a run with, longest waiting first: every settled one once all of them have settled, so one drop
 * stays in one run. None yet otherwise, unless a settled file has waited FILES_WAIT_MS.
 */
export function readyFiles(waiting: AutomationFileRow[], settled: ReadonlySet<string>, now: Date): AutomationFileRow[] {
  const ready = waiting.filter((r) => settled.has(r.name)).sort(bySeen);
  const waitedLong = ready.some((r) => now.getTime() - Date.parse(r.firstSeenAt) >= FILES_WAIT_MS);
  return ready.length === waiting.length || waitedLong ? ready : [];
}

/** What a run keeps of the files it was given: the folder they were in then, and their names. */
export interface RunFiles { folder: string; names: string[] }
export const runFiles = (r: Pick<AutomationRunRow, 'filesJson'>): RunFiles | null =>
  r.filesJson === null ? null : JSON.parse(r.filesJson) as RunFiles;

/** How a file is named to an agent: from the project's folder, quoted, so nothing in a name reads as anything else. */
export const quoted = (folder: string, name: string): string => JSON.stringify(`${folder}/${name}`);

/** As many from the front as one run is given, and always at least one. */
export function take<T extends { name: string }>(folder: string, files: T[]): T[] {
  let length = 0;
  let n = 0;
  for (const f of files.slice(0, RUN_FILES_MAX)) {
    length += quoted(folder, f.name).length;
    if (n > 0 && length > RUN_FILE_NAMES_MAX) break;
    n++;
  }
  return files.slice(0, n);
}

/**
 * The order in which **Run now** takes files: those no run has had, then those a run had longest ago, so pressing it
 * again goes on through a large folder. While the folder is watched, a waiting file that changed since the last check
 * may still be copying, so it is left out.
 */
export function runNowOrder(seen: AutomationFileRow[], found: FolderFile[], watching: boolean): FolderFile[] {
  const rows = new Map(seen.map((r) => [r.name, r]));
  return found
    .filter((f) => {
      const row = rows.get(f.name);
      return !watching || !row || row.handled || same(row, f);
    })
    .sort((a, b) => {
      const [x, y] = [rows.get(a.name), rows.get(b.name)];
      return (x?.runId ?? 0) - (y?.runId ?? 0)
        // One not seen before is newer than any that was.
        || (x && y ? bySeen(x, y) : Number(!x) - Number(!y) || byText(a.name, b.name));
    });
}

/** Whether a run for these files only follows from runs that were working: an agent may have made every one of them. */
export const isFollowOn = (files: AutomationFileRow[]): boolean => files.every((f) => f.duringRun);
