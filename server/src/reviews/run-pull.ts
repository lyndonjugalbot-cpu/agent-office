import type { AutomationRunRow, Store, TaskRow } from '../store/types.js';

/** The pull request a run reviews. Everything a later turn of the run needs is here, whatever became of the pull request's record. */
export interface RunPull {
  repo: string;
  number: number;
  title: string;
  /** The version it reviews; null until its first copy is made. */
  sha: string | null;
}

export function runPull(r: Pick<AutomationRunRow, 'pullJson'>): RunPull | null {
  if (r.pullJson === null) return null;
  const { repo, number, title, sha = null } = JSON.parse(r.pullJson) as Omit<RunPull, 'sha'> & { sha?: string | null };
  return { repo, number, title, sha };
}

/** Whether the task reviews a pull request. It is read from its run, so it stays so however the task is continued. */
export const isReview = (store: Pick<Store, 'automationRuns'>, t: Pick<TaskRow, 'automationRunId'>): boolean =>
  t.automationRunId !== null && (store.automationRuns.get(t.automationRunId)?.pullJson ?? null) !== null;
