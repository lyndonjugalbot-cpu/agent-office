import { useOffice } from '../state/store';
import { agentStatus, currentAction, statusText } from './status';

/** The hired team (fired agents are hidden); clicking a row takes you to the agent's floor. */
export function TeamList() {
  const snapshot = useOffice((s) => s.snapshot)!;
  const selectedAgentId = useOffice((s) => s.selectedAgentId);
  const showAgent = useOffice((s) => s.showAgent);
  const team = snapshot.team.filter((a) => a.firedAt === null);

  return (
    <aside data-testid="team-list" className="w-56 shrink-0 space-y-2 overflow-y-auto p-2">
      <h2 className="px-1 text-xs font-semibold uppercase tracking-wide text-muted">Team</h2>
      {team.length === 0 && <p className="px-1 text-sm text-muted">No one hired yet.</p>}
      {team.map((a) => {
        const status = agentStatus(a.id, snapshot.tasks);
        const action = currentAction(a.id, snapshot.tasks);
        return (
          <button
            key={a.id}
            data-testid={`team-row-${a.id}`}
            data-status={status}
            onClick={() => showAgent(a.id)}
            className={`flex w-full items-center gap-2 rounded-xl border bg-surface px-2 py-1.5 text-left text-sm hover:border-accent ${selectedAgentId === a.id ? 'border-accent' : 'border-line'}`}
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line bg-surface" style={{ color: a.color }}>{a.emoji}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate">{a.nickname}</span>
              {action && <span data-testid={`team-action-${a.id}`} className="block truncate text-xs text-muted">{action}</span>}
            </span>
            <span className="text-xs text-muted">{statusText(status, snapshot.planUsage.limitedUntil, new Date())}</span>
          </button>
        );
      })}
    </aside>
  );
}
