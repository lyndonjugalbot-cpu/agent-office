import { BUDGET_MAX_USD, BUDGET_MIN_USD, PROVIDER_LABELS, PROVIDER_TURN_CAP, type HiredAgent } from '@agent-office/shared';
import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { useOffice } from '../state/store';

/** Gives the agent a new task in a chosen project. */
export function TaskTab({ agent, onCreated }: { agent: HiredAgent; onCreated: (taskId: number) => void }) {
  const projects = useOffice((s) => s.snapshot!.projects);
  const selectedProjectId = useOffice((s) => s.selectedProjectId);
  const defaultBudget = useOffice((s) => s.snapshot!.settings.defaultBudgetUsd);
  const setScreen = useOffice((s) => s.setScreen);
  const [projectId, setProjectId] = useState<number | null>(selectedProjectId);
  const [budget, setBudget] = useState(String(defaultBudget));
  const [instructions, setInstructions] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = projects.find((p) => p.id === projectId) ?? projects[0];
  // Only Claude reports a cost; another provider's task is held to its step cap, so it gets no dollar budget.
  const priced = agent.provider === 'claude';

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (!chosen) return;
    setBusy(true);
    setError(null);
    try {
      const task = await api.createTask({
        agentId: agent.id, projectId: chosen.id, instructions: instructions.trim(), ...(priced ? { budgetUsd: Number(budget) } : {}),
      });
      setInstructions('');
      onCreated(task.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the task');
    } finally {
      setBusy(false);
    }
  };

  if (projects.length === 0) {
    return (
      <p className="text-sm text-muted">
        Create a project first, so {agent.nickname} knows which folder to work in.{' '}
        <button className="text-ink underline hover:text-muted" onClick={() => setScreen('projects')}>Open projects</button>
      </p>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-3 text-sm">
      <label className="block">Project
        <select data-testid="task-project" value={chosen?.id ?? ''} onChange={(e) => setProjectId(Number(e.target.value))}
          className="mt-1 w-full rounded-lg border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent [color-scheme:dark] [&>option]:bg-night px-2 py-1">
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <label className="block">What should {agent.nickname} do?
        <textarea data-testid="task-instructions" required rows={5} value={instructions} onChange={(e) => setInstructions(e.target.value)}
          className="mt-1 w-full rounded-lg border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent [color-scheme:dark] [&>option]:bg-night px-2 py-1" />
      </label>
      {priced ? (
        <label className="block">Budget for this task (USD)
          <input data-testid="task-budget" type="number" min={BUDGET_MIN_USD} max={BUDGET_MAX_USD} step="0.01" required value={budget} onChange={(e) => setBudget(e.target.value)}
            className="mt-1 w-full rounded-lg border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent [color-scheme:dark] [&>option]:bg-night px-2 py-1" />
        </label>
      ) : (
        <p data-testid="task-step-cap" className="text-xs text-muted">
          {PROVIDER_LABELS[agent.provider]} reports no cost: each run stops after {PROVIDER_TURN_CAP} steps.
        </p>
      )}
      {error && <p role="alert" className="text-danger">{error}</p>}
      <button data-testid="task-submit" type="submit" disabled={busy || !instructions.trim()}
        className="rounded-full border border-accent bg-accent-strong outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2 font-medium disabled:opacity-50">Give task</button>
    </form>
  );
}
