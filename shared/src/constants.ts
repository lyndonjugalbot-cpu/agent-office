export const PORT = 7420;
/** Claude's models as the app offers them: the newest of each first, then the ones before them. */
export const MODELS = ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-opus-5-5', 'claude-sonnet-5-5'] as const;
export type Model = (typeof MODELS)[number];
export const DEFAULT_MODEL: Model = 'claude-opus-5-6';

/** The AI subscriptions an agent can run on (providers spec §4). */
export const PROVIDERS = ['claude', 'chatgpt', 'gemini'] as const;
export type Provider = (typeof PROVIDERS)[number];
export const PROVIDER_LABELS: Record<Provider, string> = { claude: 'Claude', chatgpt: 'ChatGPT', gemini: 'Gemini' };
/**
 * Each provider's models. `default` is the tool's own default model: Codex lists none and Antigravity's list is not
 * checked yet (findings item 6), so their engines leave the model flag off for it.
 */
export const PROVIDER_MODELS: Record<Provider, readonly string[]> = { claude: MODELS, chatgpt: ['default'], gemini: ['default'] };
export const DEFAULT_MODELS: Record<Provider, string> = { claude: DEFAULT_MODEL, chatgpt: 'default', gemini: 'default' };
/** Steps a task gets each time the owner starts or continues it, the CEO's planning included: Claude's SDK turns, ChatGPT's tool steps (no-budgets spec §3). */
export const RUN_STEP_LIMIT = 60;
/** Providers whose engine exists. The others can be seen but not hired yet. */
export const RUNNABLE_PROVIDERS: readonly Provider[] = ['claude', 'chatgpt'];
export const DEFAULT_PROVIDER_ORDER: readonly Provider[] = ['claude', 'chatgpt', 'gemini'];

export const isProvider = (v: unknown): v is Provider => (PROVIDERS as readonly unknown[]).includes(v);
export const isModelOf = (provider: Provider, model: string): boolean => PROVIDER_MODELS[provider].includes(model);
/** A fallback order: every provider exactly once. */
export function isProviderOrder(v: unknown): v is Provider[] {
  return Array.isArray(v) && v.length === PROVIDERS.length && PROVIDERS.every((p) => v.includes(p));
}
export const CHEAP_TEST_MODEL: Model = 'claude-haiku-5-5';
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
  /** The task used its RUN_STEP_LIMIT steps: continuing it gives it as many again (no-budgets spec §3). */
  'limit_reached',
  'interrupted',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const ACTIVE_STATUSES: TaskStatus[] = ['working', 'waiting_for_you'];
export const RESUMABLE_STATUSES: TaskStatus[] = ['failed', 'stopped', 'limit_reached', 'interrupted'];
export const REPLYABLE_STATUSES: TaskStatus[] = ['done', ...RESUMABLE_STATUSES];
export const RESUME_PROMPT = 'Continue the task from where you stopped.';
export const DENY_DEFAULT_MESSAGE = 'The owner denied this action.';
/** Why an automation's run didn't start. */
export const SKIP_REASONS = ['still_running', 'folder_missing', 'could_not_start', 'pull_closed'] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];
export const AUTOMATION_NAME_MAX = 80;
export const AUTOMATION_RUNS_PAGE = 50;
/** The longest name of a folder an automation watches, written from the project's folder. */
export const WATCHED_FOLDER_MAX = 200;
/** What one run is given at most: this many files, and this many characters of names as its note writes them. */
export const RUN_FILES_MAX = 50;
export const RUN_FILE_NAMES_MAX = 6_000;
/** Runs in a row that only files from working runs may start before the automation turns off. */
export const FOLLOW_ONS_MAX = 5;
/** Pull requests an automation keeps a record of (GitHub trigger spec §5). */
export const PULLS_KEPT = 100;
/** The longest comment GitHub takes. */
export const REVIEW_TEXT_MAX = 65_536;
/** The last line of a review as it is offered for posting. The owner can remove it. */
export const REVIEW_SIGNATURE = 'Written with an AI agent in Agent Office.';
export const REVIEW_NEEDS_CLAUDE = 'Reviews need a Claude agent. Choose another agent, or switch this one back to Claude.';
/** `unknown`: not asked yet. `missing`: the app's GitHub tool isn't there. */
export const GITHUB_STATES = ['unknown', 'missing', 'signed_out', 'signing_in', 'signed_in', 'unreachable'] as const;
export type GitHubState = (typeof GITHUB_STATES)[number];
/**
 * What a pull request shows. `outsider`: by someone outside the repo's team, so it waits for the owner. `skipped`: no
 * longer open before it had a review. `ended`: its review stopped without being finished.
 */
export const PULL_STATUSES = ['waiting', 'draft', 'outsider', 'skipped', 'reviewing', 'ready', 'posted', 'ended'] as const;
export type PullStatus = (typeof PULL_STATUSES)[number];
/** What the agent hears when an automation's risky step went unanswered. */
export const AWAY_MESSAGE =
  "The owner is away, so this action was declined. Carry on without it, and say in your final message what you couldn't do.";
export const FALLBACK_EMOJI = '🤖';
export const DESKS_PER_ROW = 4;
export const ROOMS_PER_ROW = 2;
export const DONE_TICK_MS = 10_000;
export const CAMERA_FLY_MS = 600;
export const ACTIVITY_PAGE = 500;

/** The state of the app's own Claude sign-in. */
export const CLAUDE_STATES = ['signed_in', 'signed_out', 'wrong_method', 'unavailable'] as const;
export type ClaudeState = (typeof CLAUDE_STATES)[number];

/** Floor layout & theme templates a user can pick when creating or editing a department. */
export const DEPARTMENT_TEMPLATES = [
  'default',
  'academic',
  'design',
  'engineering',
  'finance',
  'game-development',
  'healthcare',
  'marketing',
  'paid-media',
  'support',
] as const;
export type DepartmentTemplate = (typeof DEPARTMENT_TEMPLATES)[number];
export const DEPARTMENT_TEMPLATE_LABELS: Record<DepartmentTemplate, string> = {
  default: 'Standard office',
  academic: 'Academic (reading room)',
  design: 'Design (art studio)',
  engineering: 'Engineering (dev lab)',
  finance: 'Finance (trading floor)',
  'game-development': 'Game Development (game room)',
  healthcare: 'Healthcare (clinic)',
  marketing: 'Marketing (campaign studio)',
  'paid-media': 'Paid Media (control room)',
  support: 'Support (help desk)',
};
export const DEFAULT_DEPARTMENT_COLOR = '#8b5cf6';
export const LOBBY_DIVISION = 'lobby';
export const LOBBY_MAX_AGENTS = 3;

/** The CEO: one built-in agent on the top floor who plans jobs (CEO spec §4). Its department can't come from a name. */
export const CEO_DIVISION = '_ceo';
export const CEO_ROSTER_SLUG = '_ceo';
export const isCeo = (a: { division: string }): boolean => a.division === CEO_DIVISION;
export const CEO_NICKNAME = 'CEO';
export const CEO_EMOJI = '👔';
export const CEO_COLOR = '#d4af37';
export const JOB_TEXT_MAX = 4000;
export const JOB_STEPS_MAX = 6;
/** One earlier step's final message in a handover, and all of them together (CEO spec §7.1). */
export const RESULT_PART_MAX = 4000;
export const RESULTS_MAX = 12000;
export const JOBS_PAGE = 50;
/** Finished CEO jobs in /api/state. */
export const JOBS_RECENT = 20;
/** Where a job is in its life (CEO spec §11). */
export const JOB_PHASES = ['planning', 'question', 'proposed', 'approved', 'done', 'ended'] as const;
export type JobPhase = (typeof JOB_PHASES)[number];
/** Why a job stopped between steps (CEO spec §6.3). */
export const JOB_HOLDS = ['blocked', 'check', 'agent_gone', 'folder_missing', 'could_not_start'] as const;
export type JobHold = (typeof JOB_HOLDS)[number];
/**
 * What a job shows. `plan_failed`: the CEO's answer couldn't be read twice. `queued`: approved, waiting for the job
 * before it in the project. `stopped`: its current task failed, was stopped, reached its step limit or was interrupted.
 */
export const JOB_STATUSES = ['planning', 'question', 'proposed', 'plan_failed', 'queued', 'running', 'held', 'stopped', 'done', 'ended'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];
