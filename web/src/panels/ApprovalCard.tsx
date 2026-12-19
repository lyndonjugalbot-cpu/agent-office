import type { Approval } from '@agent-office/shared';
import { useState } from 'react';
import { api, ApiError } from '../api';

/**
 * One approval: the summary, tool and input, with Approve/Deny while pending, or the decision once resolved.
 * `decided` means the approval has left the pending list but its outcome has not loaded yet: the card keeps its
 * layout (buttons off, the answer beside them) so nothing below it moves.
 */
export function ApprovalCard({ approval, decided = false }: { approval: Approval; decided?: boolean }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  // The answer this card sent; the buttons stay off once it is accepted.
  const [answered, setAnswered] = useState<'approve' | 'deny' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pending = approval.status === 'pending';
  const closed = decided || answered !== null;

  const decide = async (decision: 'approve' | 'deny'): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await api.decide(approval.id, { decision, ...(decision === 'deny' && note.trim() ? { note: note.trim() } : {}) });
      setAnswered(decision);
    } catch (e) {
      // A 409 means someone else answered first; the live event will clear this card.
      setError(e instanceof ApiError && e.status === 409 ? 'Already decided' : e instanceof Error ? e.message : 'Could not send the answer');
    } finally {
      setBusy(false);
    }
  };

  const id = approval.id;
  return (
    <div data-testid={`approval-${id}`} data-status={approval.status} className="space-y-2 rounded-xl border border-warn/60 bg-night-2 p-3 backdrop-blur-md text-sm">
      <p className="font-medium">{approval.summary}</p>
      <p className="text-xs text-muted">Tool: {approval.toolName}</p>
      <details className="text-xs">
        <summary className="cursor-pointer text-muted">Input</summary>
        <pre className="mt-1 overflow-x-auto rounded-lg bg-night-2 p-2">{JSON.stringify(approval.input, null, 2)}</pre>
      </details>
      {pending ? (
        <div className="space-y-2">
          <input data-testid={`deny-note-${id}`} value={note} disabled={closed} onChange={(e) => setNote(e.target.value)}
            placeholder="Note for the agent (optional)" className="w-full rounded-lg border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent [color-scheme:dark] [&>option]:bg-night px-2 py-1" />
          {/* e.detail > 1: the later clicks of a double-click, which must not answer anything. */}
          <div className="flex items-center gap-2">
            <button data-testid={`approve-${id}`} disabled={busy || closed} className="rounded-full border border-accent bg-accent-strong outline-none focus-visible:ring-2 focus-visible:ring-accent px-3 py-1 disabled:opacity-50"
              onClick={(e) => e.detail <= 1 && void decide('approve')}>Approve</button>
            <button data-testid={`deny-${id}`} disabled={busy || closed} className="rounded-full border border-danger bg-surface text-danger outline-none focus-visible:ring-2 focus-visible:ring-accent px-3 py-1 disabled:opacity-50"
              onClick={(e) => e.detail <= 1 && void decide('deny')}>Deny</button>
            {closed && (
              <span data-testid={`approval-answered-${id}`} className="text-xs text-ink">
                {answered === 'approve' ? 'Approved' : answered === 'deny' ? 'Denied' : 'Answered'}
              </span>
            )}
          </div>
        </div>
      ) : (
        <p data-testid={`approval-outcome-${id}`} className="text-xs text-ink">
          {approval.status === 'approved' ? 'Approved' : approval.status === 'denied' ? 'Denied' : 'Cancelled'}
          {approval.note ? `: ${approval.note}` : ''}
        </p>
      )}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  );
}
