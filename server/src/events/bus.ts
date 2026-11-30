import type { ServerEvent } from '@agent-office/shared';

type Listener = (e: ServerEvent) => void;

export class EventBus {
  private listeners = new Set<Listener>();

  emit(e: ServerEvent): void {
    for (const fn of [...this.listeners]) fn(e);
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
}
