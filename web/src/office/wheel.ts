/**
 * Turns wheel events into zoom steps. The first event of a gesture (after a WHEEL_IDLE_MS pause) is a step at once,
 * whatever its size: a slow mouse-wheel notch can be as small as 4 px. After that, a trackpad's many small deltas,
 * and the inertia after a flick, add up to a step only every WHEEL_STEP_PX. A pinch (ctrlKey) is finer.
 */
export const WHEEL_STEP_PX = 80;
export const PINCH_STEP_PX = 10;
/** A pause this long starts a new gesture: its first event steps, and what was added up so far is dropped. */
export const WHEEL_IDLE_MS = 150;
/** At most one step this often, however fast the deltas come. */
export const WHEEL_STEP_MS = 120;

export interface WheelState { acc: number; lastEvent: number; lastStep: number }
export interface WheelInput { deltaY: number; deltaMode: number; ctrlKey: boolean }

export const wheelState = (): WheelState => ({ acc: 0, lastEvent: -Infinity, lastStep: -Infinity });

/** Pixels for a line (Firefox) or page delta. */
const PX_PER_MODE = [1, 40, 800];

/** Adds one wheel event (at `now` ms) to `s`; returns 1 to zoom in, -1 to zoom out, 0 for no step yet. */
export function wheelStep(s: WheelState, e: WheelInput, now: number): 1 | -1 | 0 {
  // A horizontal swipe or shift+wheel has no vertical part: not a zoom.
  if (e.deltaY === 0 || !Number.isFinite(e.deltaY)) return 0;
  const dy = e.deltaY * (PX_PER_MODE[e.deltaMode] ?? 1);
  const fresh = now - s.lastEvent >= WHEEL_IDLE_MS;
  s.lastEvent = now;
  if (fresh) {
    // A new gesture steps at once (the pause is longer than WHEEL_STEP_MS, so the rate limit holds).
    s.acc = 0;
    s.lastStep = now;
    return dy < 0 ? 1 : -1;
  }
  // A turn the other way starts adding up from nothing.
  if (Math.sign(dy) !== Math.sign(s.acc)) s.acc = 0;
  const threshold = e.ctrlKey ? PINCH_STEP_PX : WHEEL_STEP_PX;
  s.acc += dy;
  if (Math.abs(s.acc) < threshold) return 0;
  if (now - s.lastStep < WHEEL_STEP_MS) {
    // Too soon: hold at one step's worth, so inertia cannot bank several.
    s.acc = Math.sign(s.acc) * threshold;
    return 0;
  }
  const dir = s.acc < 0 ? 1 : -1;
  s.acc = 0;
  s.lastStep = now;
  return dir;
}
