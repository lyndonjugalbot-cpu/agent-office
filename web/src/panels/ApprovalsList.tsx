import { useOffice } from '../state/store';
import { ApprovalCard } from './ApprovalCard';

/** Every pending approval, so any agent's request can be answered without opening that agent. */
export function ApprovalsList() {
  const snapshot = useOffice((s) => s.snapshot)!;
  const setScreen = useOffice((s) => s.setScreen);
  return (
    <div className="flex-1 overflow-y-auto p-4">
      <div className="mx-auto max-w-xl space-y-3 text-sm">
        <div className="flex items-center">
          <h1 className="text-lg font-semibold">Waiting for you</h1>
          <button className="ml-auto text-slate-400 hover:text-white" onClick={() => setScreen('office')}>Close</button>
        </div>
        <div data-testid="approvals-list" className="space-y-3">
          {snapshot.approvals.length === 0 && <p className="text-slate-400">Nothing is waiting for you.</p>}
          {snapshot.approvals.map((a) => {
            const task = snapshot.tasks.find((t) => t.id === a.taskId);
            const agent = task && snapshot.team.find((m) => m.id === task.agentId);
            return (
              <div key={a.id} className="space-y-1">
                <p className="text-xs text-slate-400">{agent ? `${agent.emoji} ${agent.nickname}` : 'An agent'}{task ? ` · ${task.instructions.slice(0, 60)}` : ''}</p>
                <ApprovalCard approval={a} />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
