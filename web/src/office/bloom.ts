/**
 * The bloom governor: watches the frame rate and switches bloom off for good when it stays low, so slow machines keep a
 * smooth office. Pure: a tick returns the next state, and `on` never goes back to true.
 */
export interface Governor { on: boolean; start: number | null; frames: number; low: number; last: number | null }

export const BLOOM = { threshold: 0.9, intensity: 0.8, windowMs: 2000, minFps: 50, lowWindows: 2, gapMs: 500 } as const;

export const newGovernor = (): Governor => ({ on: true, start: null, frames: 0, low: 0, last: null });

/**
 * One frame. `skip` (the camera is gliding) and a gap over `gapMs` throw the current window away. The gap is the larger
 * of the frame's delta and the wall-clock time since the last tick: a hidden tab shows in the delta, but a paused
 * frameloop (a panel is open) restarts the renderer's clock, so its first delta is small and only the wall clock sees it.
 * A window closes after `windowMs`; under `minFps` on average it counts as low, else the streak resets.
 */
export function tickGovernor(g: Governor, nowMs: number, deltaMs: number, skip: boolean): Governor {
  if (!g.on) return g;
  const gap = Math.max(deltaMs, g.last === null ? 0 : nowMs - g.last);
  if (skip || gap > BLOOM.gapMs) return { ...g, start: null, frames: 0, last: nowMs };
  if (g.start === null) return { ...g, start: nowMs, frames: 0, last: nowMs };
  const frames = g.frames + 1;
  const elapsed = nowMs - g.start;
  if (elapsed < BLOOM.windowMs) return { ...g, frames, last: nowMs };
  const low = frames / (elapsed / 1000) < BLOOM.minFps ? g.low + 1 : 0;
  return { on: low < BLOOM.lowWindows, start: nowMs, frames: 0, low, last: nowMs };
}
