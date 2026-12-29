import type { Task } from '@agent-office/shared';
import { statusLabel } from './status';

/** What a history row says beside the task: how it ended. Nothing is priced (no-budgets spec §4). */
export const rowText = (t: Task): string => statusLabel(t.status);

/** The agent's tasks the owner gave, newest first: the fetched ones with their live rows on top, without automation runs. */
export function ownTasks(fetched: Task[], live: Task[], agentId: number): Task[] {
  const byId = new Map(fetched.map((t) => [t.id, t]));
  for (const t of live) if (t.agentId === agentId && t.automationRunId == null) byId.set(t.id, t);
  return [...byId.values()].sort((a, b) => b.id - a.id);
}
