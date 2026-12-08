/**
 * One kind of model or picture, loading and failing on its own: an error boundary round a Suspense. While the kind
 * loads, and for good once it fails, `fallback` stands in (nothing by default). A failure logs one warning and never
 * reaches the scene.
 */
import { Component, Suspense, useEffect, type JSX, type ReactNode } from 'react';
import type { Settle } from '../lookState';

/** How a kind ended up. */
export type Outcome = Exclude<Settle, 'loading'>;

class Boundary extends Component<
  { warning: string; fallback: ReactNode; onFail?: () => void; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  componentDidCatch(error: unknown): void {
    console.warn(this.props.warning, error);
    this.props.onFail?.();
  }
  render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** Mounted after the kind's children, inside its Suspense: its effect runs once they have all loaded. */
function Loaded({ onSettle }: { onSettle: (outcome: Outcome) => void }): null {
  useEffect(() => onSettle('loaded'), [onSettle]);
  return null;
}

export interface KindProps {
  /** The kind, for the warning. */
  name: string;
  children: ReactNode;
  /** Drawn while the kind loads and after it fails. */
  fallback?: ReactNode;
  /** The warning logged on failure; by default the street's, whose kinds are left out. */
  warning?: string;
  /** Told 'loaded' once the kind has loaded and mounted, or 'failed'. Keep it stable (useCallback). */
  onSettle?: (outcome: Outcome) => void;
}

export function Kind({ name, children, fallback = null, warning, onSettle }: KindProps): JSX.Element {
  return (
    <Boundary warning={warning ?? `The street's ${name} failed to load and are left out:`} fallback={fallback}
      onFail={onSettle && (() => onSettle('failed'))}>
      <Suspense fallback={fallback}>
        {children}
        {onSettle && <Loaded onSettle={onSettle} />}
      </Suspense>
    </Boundary>
  );
}
