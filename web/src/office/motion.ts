let query: MediaQueryList | null | undefined;

/** The owner's "reduce motion" setting (read live): the camera jumps instead of flying and figures do not type. */
export function prefersReducedMotion(): boolean {
  try {
    if (query === undefined) query = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;
    return query?.matches ?? false;
  } catch {
    return false;
  }
}
