import { useOffice } from '../state/store';
import { agentStatus, currentAction, statusLabel } from './status';

/** The hired team (fired agents are hidden); clicking a row selects the agent. */
export function TeamList() {
  const snapshot = useOffice((s) => s.snapshot)!;
  const selectedAgentId = useOffice((s) => s.selectedAgentId);
  const selectAgent = useOffice((s) => s.selectAgent);
  const setScreen = useOffice((s) => s.setScreen);
  const team = snapshot.team.filter((a) => a.firedAt === null);

  return (
    <aside data-testid="team-list" className="w-56 shrink-0 space-y-1 overflow-y-auto bg-slate-900 p-2">
      <h2 className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Team</h2>
      {team.length === 0 && <p className="px-1 text-sm text-slate-500">No one hired yet.</p>}
      {team.map((a) => {
        const status = agentStatus(a.id, snapshot.tasks);
        const action = currentAction(a.id, snapshot.tasks);
        return (
          <button
            key={a.id}
            data-testid={`team-row-${a.id}`}
            data-status={status}
            onClick={() => {
              selectAgent(a.id);
              setScreen('office');
            }}
            className={`flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm hover:bg-slate-800 ${selectedAgentId === a.id ? 'bg-slate-800' : ''}`}
          >
            <span style={{ color: a.color }}>{a.emoji}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate">{a.nickname}</span>
              {action && <span data-testid={`team-action-${a.id}`} className="block truncate text-xs text-slate-500">{action}</span>}
            </span>
            <span className="text-xs text-slate-400">{statusLabel(status)}</span>
          </button>
        );
      })}
    </aside>
  );
}
