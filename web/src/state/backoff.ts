/** Retries `run` with growing delays: 1s, 2s, 4s ... capped at 10s. `reset` (on success) restarts the schedule. */
export function createBackoff(run: () => void): { failed(): void; reset(): void; cancel(): void } {
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  return {
    failed() {
      if (timer !== undefined) return;
      const delay = Math.min(1000 * 2 ** attempt, 10_000);
      attempt++;
      timer = setTimeout(() => {
        timer = undefined;
        run();
      }, delay);
    },
    reset() {
      attempt = 0;
      cancel();
    },
    cancel,
  };
}
