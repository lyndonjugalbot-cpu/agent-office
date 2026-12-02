import type { Approval } from '@agent-office/shared';
import { useState } from 'react';
import { api, ApiError } from '../api';

/** One approval: the summary, tool and input, with Approve/Deny while pending, or the decision once resolved. */
export function ApprovalCard({ approval }: { approval: Approval }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  // After a successful answer the buttons stay off until the live event replaces this card.
  const [decided, setDecided] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = approval.status === 'pending';

  const decide = async (decision: 'approve' | 'deny'): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await api.decide(approval.id, { decision, ...(decision === 'deny' && note.trim() ? { note: note.trim() } : {}) });
      setDecided(true);
    } catch (e) {
      // A 409 means someone else answered first; the live event will clear this card.
      setError(e instanceof ApiError && e.status === 409 ? 'Already decided' : e instanceof Error ? e.message : 'Could not send the answer');
    } finally {
      setBusy(false);
    }
  };

  const id = approval.id;
  return (
    <div data-testid={`approval-${id}`} data-status={approval.status} className="space-y-2 rounded border border-amber-600/60 bg-slate-900 p-3 text-sm">
      <p className="font-medium">{approval.summary}</p>
      <p className="text-xs text-slate-400">Tool: {approval.toolName}</p>
      <details className="text-xs">
        <summary className="cursor-pointer text-slate-400">Input</summary>
        <pre className="mt-1 overflow-x-auto rounded bg-slate-950 p-2">{JSON.stringify(approval.input, null, 2)}</pre>
      </details>
      {pending ? (
        <div className="space-y-2">
          <input data-testid={`deny-note-${id}`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note for the agent (optional)"
            className="w-full rounded bg-slate-800 px-2 py-1" />
          <div className="flex gap-2">
            <button data-testid={`approve-${id}`} disabled={busy || decided} className="rounded bg-emerald-600 px-3 py-1 disabled:opacity-50"
              onClick={() => void decide('approve')}>Approve</button>
            <button data-testid={`deny-${id}`} disabled={busy || decided} className="rounded bg-red-700 px-3 py-1 disabled:opacity-50"
              onClick={() => void decide('deny')}>Deny</button>
          </div>
        </div>
      ) : (
        <p data-testid={`approval-outcome-${id}`} className="text-xs text-slate-300">
          {approval.status === 'approved' ? 'Approved' : approval.status === 'denied' ? 'Denied' : 'Cancelled'}
          {approval.note ? `: ${approval.note}` : ''}
        </p>
      )}
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
    </div>
  );
}
