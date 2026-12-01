import type { ServerEvent } from '@agent-office/shared';

type Listener = (e: ServerEvent) => void;

export class EventBus {
  private listeners = new Set<Listener>();

  /** Delivers to every listener. A throwing listener is logged and never stops the others. */
  emit(e: ServerEvent): void {
    for (const fn of [...this.listeners]) {
      try {
        fn(e);
      } catch (err) {
        console.error(`EventBus listener failed on ${e.type}:`, err);
      }
    }
  }

  /** Number of live subscriptions. */
  get size(): number {
    return this.listeners.size;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
}
