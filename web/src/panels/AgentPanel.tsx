import { useState } from 'react';
import { useOffice } from '../state/store';
import { ActivityTab } from './ActivityTab';
import { HistoryTab } from './HistoryTab';
import { ProfileTab } from './ProfileTab';
import { TaskTab } from './TaskTab';
import { statusTask } from './status';

type Tab = 'task' | 'activity' | 'history' | 'profile';
const TABS: Array<[Tab, string]> = [['task', 'Task'], ['activity', 'Activity'], ['history', 'History'], ['profile', 'Profile']];

/** The selected agent's panel. Remounts per agent (keyed by id), so the open task and tab never leak between agents. */
export function AgentPanel() {
  const id = useOffice((s) => s.selectedAgentId);
  const agent = useOffice((s) => s.snapshot!.team.find((a) => a.id === id && a.firedAt === null));
  if (!agent) return null;
  return <Panel key={agent.id} agentId={agent.id} />;
}

function Panel({ agentId }: { agentId: number }) {
  const agent = useOffice((s) => s.snapshot!.team.find((a) => a.id === agentId))!;
  const tasks = useOffice((s) => s.snapshot!.tasks);
  const selectAgent = useOffice((s) => s.selectAgent);
  // A task waiting for the owner opens on its Activity tab, where the approval is.
  const [tab, setTab] = useState<Tab>(() => (tasks.some((t) => t.agentId === agentId && t.status === 'waiting_for_you') ? 'activity' : 'task'));
  const [picked, setPicked] = useState<number | null>(null);
  // Until a task is picked, show the agent's current one, else its newest.
  const mine = tasks.filter((t) => t.agentId === agentId);
  const newest = mine.reduce<number | null>((n, t) => (n === null || t.id > n ? t.id : n), null);
  const taskId = picked ?? statusTask(agentId, tasks)?.id ?? newest;
  const open = (id: number): void => {
    setPicked(id);
    setTab('activity');
  };

  return (
    <section data-testid="agent-panel" className="flex w-full max-w-md flex-col self-stretch overflow-hidden border-l border-line bg-night-2 backdrop-blur-md md:ml-auto">
      <header className="flex items-center gap-2 p-3">
        <span style={{ color: agent.color }}>{agent.emoji}</span>
        <h2 className="min-w-0 flex-1 truncate font-semibold">{agent.nickname}</h2>
        <button aria-label="Close panel" className="text-muted hover:text-ink" onClick={() => selectAgent(null)}>✕</button>
      </header>
      <nav className="flex gap-1 px-3">
        {TABS.map(([t, label]) => (
          <button key={t} data-testid={`tab-${t}`} aria-pressed={tab === t} onClick={() => setTab(t)}
            className={`rounded-t-lg px-3 py-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent ${tab === t ? 'bg-surface' : 'text-muted hover:text-ink'}`}>{label}</button>
        ))}
      </nav>
      <div className="flex-1 overflow-y-auto bg-surface p-3">
        {tab === 'task' && <TaskTab agent={agent} onCreated={open} />}
        {tab === 'activity' && <ActivityTab taskId={taskId} />}
        {tab === 'history' && <HistoryTab agentId={agentId} onPick={open} />}
        {tab === 'profile' && <ProfileTab agent={agent} />}
      </div>
    </section>
  );
}
