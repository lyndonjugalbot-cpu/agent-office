import type { AgentStatus } from '../panels/status';

/**
 * The status icon above an agent (§11.2): a pulsing amber ⚑ while it waits for the owner, a small clock while queued,
 * a green tick after a done task and a red marker for a failed, over-budget or interrupted task the owner has not
 * opened. The pulse is CSS, so it costs no 3D frames.
 */
export function StatusMarker({ agentId, status, alert, tick }: { agentId: number; status: AgentStatus; alert: boolean; tick: boolean }) {
  return (
    <>
      {status === 'waiting_for_you' && (
        <span data-testid={`agent-flag-${agentId}`} title="Waiting for you" className="text-lg leading-none text-amber-400 motion-safe:animate-pulse">⚑</span>
      )}
      {status === 'queued' && <span data-testid={`agent-clock-${agentId}`} title="Queued" className="text-sm leading-none">🕒</span>}
      {alert && (
        <span data-testid={`agent-alert-${agentId}`} title="Needs a look"
          className="flex h-4 w-4 items-center justify-center rounded-full bg-red-600 text-[10px] font-bold leading-none text-white">!</span>
      )}
      {tick && (
        <span data-testid={`agent-tick-${agentId}`} title="Done"
          className="flex h-4 w-4 items-center justify-center rounded-full bg-green-600 text-[10px] font-bold leading-none text-white">✓</span>
      )}
    </>
  );
}
