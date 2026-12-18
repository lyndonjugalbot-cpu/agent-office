import {
  DEFAULT_DEPARTMENT_COLOR, DEPARTMENT_TEMPLATES, DEPARTMENT_TEMPLATE_LABELS,
  type Department, type DepartmentTemplate,
} from '@agent-office/shared';
import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { useOffice } from '../state/store';

const errText = (e: unknown, fallback: string): string => (e instanceof Error ? e.message : fallback);
const field = 'mt-1 w-full rounded-lg border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent [color-scheme:dark] [&>option]:bg-night px-2 py-1';

export function DepartmentsScreen() {
  const snapshot = useOffice((s) => s.snapshot)!;
  const setScreen = useOffice((s) => s.setScreen);
  const enterFloor = useOffice((s) => s.enterFloor);

  const [label, setLabel] = useState('');
  const [template, setTemplate] = useState<DepartmentTemplate>('default');
  const [color, setColor] = useState(DEFAULT_DEPARTMENT_COLOR);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const create = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (!label.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.createDepartment({ label: label.trim(), template, color });
      setLabel('');
      setTemplate('default');
    } catch (err) {
      setError(errText(err, 'Could not add the department'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (d: Department, force: boolean): Promise<void> => {
    if (d.agentIds.length > 0 && !force) {
      setConfirmRemove(d.division);
      return;
    }
    setRemoving(d.division);
    setError(null);
    try {
      await api.removeDepartment(d.division, force);
      setConfirmRemove(null);
    } catch (err) {
      setError(errText(err, 'Could not remove the department'));
    } finally {
      setRemoving(null);
    }
  };

  const departments = [...snapshot.departments].sort((a, b) => a.order - b.order);

  return (
    <div className="flex-1 overflow-y-auto p-4">
      <div className="mx-auto max-w-xl space-y-6 text-sm">
        <div className="flex items-center">
          <h1 className="text-lg font-semibold">Building &amp; Departments</h1>
          <button className="ml-auto text-muted hover:text-ink" onClick={() => setScreen('office')}>Close</button>
        </div>

        <form onSubmit={create} className="space-y-3 rounded-2xl border border-line bg-surface p-4">
          <h2 className="font-semibold">Add a department</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">Name
              <input
                data-testid="dept-label"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. Growth Lab"
                required
                className={field}
              />
            </label>
            <label className="block">Floor style
              <select
                data-testid="dept-template"
                value={template}
                onChange={(e) => setTemplate(e.target.value as DepartmentTemplate)}
                className={field}
              >
                {DEPARTMENT_TEMPLATES.map((t) => (
                  <option key={t} value={t}>{DEPARTMENT_TEMPLATE_LABELS[t]}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="flex items-center gap-3">
            <span>Accent colour</span>
            <input
              data-testid="dept-color"
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="h-7 w-12 cursor-pointer rounded border border-line bg-transparent"
            />
          </label>
          <button
            data-testid="dept-create"
            type="submit"
            disabled={busy || !label.trim()}
            className="rounded-full border border-accent bg-accent-strong outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2 font-medium disabled:opacity-50"
          >
            {busy ? 'Adding…' : 'Add department'}
          </button>
        </form>

        {error && <p role="alert" className="text-danger">{error}</p>}

        <section className="space-y-2">
          <h2 className="font-semibold">Current floors ({departments.length})</h2>
          {departments.length === 0 ? (
            <p data-testid="dept-empty" className="text-muted">No departments yet. Add one above or hire an agent to create their floor.</p>
          ) : (
            <ul className="space-y-2">
              {departments.map((d) => {
                const count = d.agentIds.length;
                const confirming = confirmRemove === d.division;
                const templateName = d.template && (DEPARTMENT_TEMPLATES as readonly string[]).includes(d.template)
                  ? DEPARTMENT_TEMPLATE_LABELS[d.template as DepartmentTemplate]
                  : null;
                return (
                  <li key={d.division} data-testid={`dept-row-${d.division}`} className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface p-3">
                    <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: d.color }} />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium">{d.label}</div>
                      <div className="text-xs text-muted">
                        {count} {count === 1 ? 'agent' : 'agents'}
                        {templateName ? ` · ${templateName}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setScreen('office');
                        enterFloor(d.division);
                      }}
                      className="rounded-full border border-line bg-night px-3 py-1 text-xs hover:border-accent"
                    >
                      Visit
                    </button>
                    {confirming ? (
                      <div className="flex items-center gap-2">
                        <button
                          data-testid={`dept-confirm-remove-${d.division}`}
                          type="button"
                          disabled={removing === d.division}
                          onClick={() => void remove(d, true)}
                          className="rounded-full border border-danger bg-danger/20 px-3 py-1 text-xs text-danger disabled:opacity-50"
                        >
                          Remove &amp; fire {count}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRemove(null)}
                          className="text-xs text-muted hover:text-ink"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        data-testid={`dept-remove-${d.division}`}
                        type="button"
                        disabled={removing === d.division}
                        onClick={() => void remove(d, false)}
                        className="rounded-full border border-line bg-night px-3 py-1 text-xs text-danger hover:border-danger disabled:opacity-50"
                      >
                        Remove
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
