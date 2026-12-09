export const PORT = 7420;
export const MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] as const;
export type Model = (typeof MODELS)[number];
export const DEFAULT_MODEL: Model = 'claude-opus-5-5';
export const CHEAP_TEST_MODEL: Model = 'claude-haiku-5-5';
export const DEFAULT_BUDGET_USD = 5;
/** The allowed range for any budget in USD (a task's, the default, or the extra one to continue with). */
export const BUDGET_MIN_USD = 0.1;
export const BUDGET_MAX_USD = 100;
export const DEFAULT_CONCURRENCY = 3;
export const CONCURRENCY_MIN = 1;
export const CONCURRENCY_MAX = 4;
export const TASK_STATUSES = [
  'queued',
  'working',
  'waiting_for_you',
  /** The Claude plan's limit was reached: the task resumes by itself, in its own session, at the reset (spec §6.2). */
  'waiting_for_plan',
  'done',
  'failed',
  'stopped',
  'budget_reached',
  'interrupted',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const ACTIVE_STATUSES: TaskStatus[] = ['working', 'waiting_for_you'];
export const RESUMABLE_STATUSES: TaskStatus[] = ['failed', 'stopped', 'budget_reached', 'interrupted'];
export const REPLYABLE_STATUSES: TaskStatus[] = ['done', ...RESUMABLE_STATUSES];
export const RESUME_PROMPT = 'Continue the task from where you stopped.';
export const DENY_DEFAULT_MESSAGE = 'The owner denied this action.';
export const FALLBACK_EMOJI = '🤖';
export const DESKS_PER_ROW = 4;
export const ROOMS_PER_ROW = 2;
export const DONE_TICK_MS = 10_000;
export const CAMERA_FLY_MS = 600;
export const ACTIVITY_PAGE = 500;

/** The state of the app's own Claude sign-in. */
export const CLAUDE_STATES = ['signed_in', 'signed_out', 'wrong_method', 'unavailable'] as const;
export type ClaudeState = (typeof CLAUDE_STATES)[number];
