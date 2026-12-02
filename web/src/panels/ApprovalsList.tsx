import type { Approval } from '@agent-office/shared';
import { useEffect, useState } from 'react';
import { useOffice } from '../state/store';
import { ApprovalCard } from './ApprovalCard';
import type { ApprovalCardModel } from './activity';
import { createApprovalHold, DECIDED_HOLD_MS } from './approvalHold';

/** The live pending list, with each just-decided card held in its place for a moment (see createApprovalHold). */
function useHeldApprovals(live: Approval[]): ApprovalCardModel[] {
  const [hold] = useState(() => createApprovalHold(DECIDED_HOLD_MS, (c) => setCards(c)));
  const [cards, setCards] = useState<ApprovalCardModel[]>(() => hold.update(live));
  useEffect(() => setCards(hold.update(live)), [hold, live]);
  useEffect(() => () => hold.dispose(), [hold]);
  return cards;
}

/** Every pending approval, so any agent's request can be answered without opening that agent. */
export function ApprovalsList() {
  const snapshot = useOffice((s) => s.snapshot)!;
  const setScreen = useOffice((s) => s.setScreen);
  const cards = useHeldApprovals(snapshot.approvals);
  return (
    <div className="flex-1 overflow-y-auto p-4">
      <div className="mx-auto max-w-xl space-y-3 text-sm">
        <div className="flex items-center">
          <h1 className="text-lg font-semibold">Waiting for you</h1>
          <button className="ml-auto text-slate-400 hover:text-white" onClick={() => setScreen('office')}>Close</button>
        </div>
        <div data-testid="approvals-list" className="space-y-3">
          {cards.length === 0 && <p className="text-slate-400">Nothing is waiting for you.</p>}
          {cards.map(({ approval: a, decided }) => {
            const task = snapshot.tasks.find((t) => t.id === a.taskId);
            const agent = task && snapshot.team.find((m) => m.id === task.agentId);
            return (
              <div key={a.id} className="space-y-1">
                <p className="text-xs text-slate-400">{agent ? `${agent.emoji} ${agent.nickname}` : 'An agent'}{task ? ` · ${task.instructions.slice(0, 60)}` : ''}</p>
                <ApprovalCard approval={a} decided={decided} />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
