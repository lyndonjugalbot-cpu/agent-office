import type { Approval } from '@agent-office/shared';
import type { ApprovalCardModel } from './activity';

/** How long a just-decided card stays in its place (showing its outcome) before the list closes up. */
export const DECIDED_HOLD_MS = 1500;

/**
 * Keeps the cards of a live pending list steady: an approval that leaves the list stays in its slot, marked decided,
 * for `holdMs`, then goes (`onChange` gets the new list). New approvals are added after the existing cards, so a
 * decision never moves another card under the cursor.
 */
export function createApprovalHold(
  holdMs: number,
  onChange: (cards: ApprovalCardModel[]) => void,
): { update(live: Approval[]): ApprovalCardModel[]; dispose(): void } {
  let shown: ApprovalCardModel[] = [];
  const timers = new Map<number, ReturnType<typeof setTimeout>>();

  const update = (live: Approval[]): ApprovalCardModel[] => {
    const liveById = new Map(live.map((a) => [a.id, a]));
    const next = shown.map((c): ApprovalCardModel => {
      const id = c.approval.id;
      const now = liveById.get(id);
      if (now) {
        clearTimeout(timers.get(id));
        timers.delete(id);
        return { approval: now, decided: false };
      }
      if (!timers.has(id)) {
        timers.set(id, setTimeout(() => {
          timers.delete(id);
          shown = shown.filter((s) => s.approval.id !== id);
          onChange(shown);
        }, holdMs));
      }
      return { approval: c.approval, decided: true };
    });
    for (const a of live) if (!next.some((c) => c.approval.id === a.id)) next.push({ approval: a, decided: false });
    shown = next;
    return shown;
  };

  return {
    update,
    dispose() {
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
    },
  };
}
