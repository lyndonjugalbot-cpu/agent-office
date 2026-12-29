import { BUDGET_MAX_USD, BUDGET_MIN_USD, JOB_STEPS_MAX, PROVIDER_LABELS, PROVIDER_TURN_CAP } from '@agent-office/shared';
import { useOffice } from '../../state/store';
import { parseBudget } from '../budget';
import { stepAgents, type StepDraft } from './view';

const field = 'mt-1 w-full rounded-lg border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent [color-scheme:dark] [&>option]:bg-night px-2 py-1';
const small = 'rounded-full border border-line bg-surface px-2 py-0.5 text-xs outline-none hover:border-accent focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40';

/**
 * Numbered step cards (CEO spec §9.3, §9.4): agent, instructions, budget and "Check with me first" (never on the last
 * step), with Add a step, Remove, Move up and Move down. `first` numbers the cards after steps that already ran (or the
 * automation form's own first step); `min` and `max` are how few and how many cards it may hold.
 */
export function StepsEditor({ steps, onChange, first = 1, min = 1, max = JOB_STEPS_MAX, total: showTotal = true, testId = 'steps' }: {
  steps: StepDraft[]; onChange(steps: StepDraft[]): void; first?: number; min?: number; max?: number; total?: boolean; testId?: string;
}) {
  const team = useOffice((s) => s.snapshot!.team);
  const defaultBudget = useOffice((s) => s.snapshot!.settings.defaultBudgetUsd);
  const agents = stepAgents(team);
  const set = (i: number, patch: Partial<StepDraft>): void => onChange(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const move = (i: number, by: -1 | 1): void => {
    const next = [...steps];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    onChange(next);
  };
  const total = steps.reduce((sum, s) => {
    const a = agents.find((x) => x.id === s.agentId);
    return sum + (a?.provider === 'claude' ? parseBudget(s.budget) ?? 0 : 0);
  }, 0);

  return (
    <div data-testid={testId} className="space-y-2">
      {steps.map((s, i) => {
        const agent = agents.find((a) => a.id === s.agentId);
        const priced = !agent || agent.provider === 'claude';
        const last = i === steps.length - 1;
        const n = first + i;
        return (
          <fieldset key={i} data-testid={`${testId}-card-${i}`} className="space-y-2 rounded-xl border border-line bg-night-2 p-2">
            <legend className="sr-only">Step {n}</legend>
            <div className="flex items-center gap-1">
              <span className="flex-1 text-xs font-semibold uppercase tracking-wide text-muted">Step {n}</span>
              <button type="button" className={small} aria-label={`Move step ${n} up`} disabled={i === 0} onClick={() => move(i, -1)}>Move up</button>
              <button type="button" className={small} aria-label={`Move step ${n} down`} disabled={last} onClick={() => move(i, 1)}>Move down</button>
              <button type="button" data-testid={`${testId}-remove-${i}`} className={small} aria-label={`Remove step ${n}`} disabled={steps.length <= min}
                onClick={() => onChange(steps.filter((_, j) => j !== i))}>Remove</button>
            </div>
            <label className="block text-sm">Agent
              <select data-testid={`${testId}-agent-${i}`} value={agent?.id ?? ''} onChange={(e) => set(i, { agentId: e.target.value === '' ? null : Number(e.target.value) })} className={field}>
                <option value="">Pick an agent</option>
                {agents.map((a) => <option key={a.id} value={a.id}>{a.nickname}</option>)}
              </select>
            </label>
            {s.agentId !== null && !agent && <p className="text-xs text-danger">This agent has left the team. Pick another one.</p>}
            <label className="block text-sm">What should they do?
              <textarea data-testid={`${testId}-instructions-${i}`} rows={3} value={s.instructions} onChange={(e) => set(i, { instructions: e.target.value })} className={field} />
            </label>
            {priced ? (
              <label className="block text-sm">Budget (USD)
                <input data-testid={`${testId}-budget-${i}`} type="number" min={BUDGET_MIN_USD} max={BUDGET_MAX_USD} step="0.01" value={s.budget}
                  onChange={(e) => set(i, { budget: e.target.value })} className={field} />
              </label>
            ) : (
              <p className="text-xs text-muted">{PROVIDER_LABELS[agent.provider]} reports no cost: this step stops after {PROVIDER_TURN_CAP} steps.</p>
            )}
            {!last && (
              <label className="flex items-center gap-2 text-sm">
                <input data-testid={`${testId}-check-${i}`} type="checkbox" checked={s.checkAfter} onChange={(e) => set(i, { checkAfter: e.target.checked })} />
                Check with me before the next step
              </label>
            )}
          </fieldset>
        );
      })}
      <div className="flex items-center gap-2">
        <button type="button" data-testid={`${testId}-add`} className={small} disabled={steps.length >= max}
          onClick={() => onChange([...steps, { agentId: null, instructions: '', budget: String(defaultBudget), checkAfter: false }])}>Add a step</button>
        <span className="flex-1" />
        {showTotal && <span data-testid={`${testId}-total`} className="text-xs text-muted">Budget in all: ${total.toFixed(2)}</span>}
      </div>
    </div>
  );
}
