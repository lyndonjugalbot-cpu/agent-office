import { z } from 'zod';
import {
  AUTOMATION_NAME_MAX, CLAUDE_STATES, CONCURRENCY_MAX, CONCURRENCY_MIN, DEPARTMENT_TEMPLATES, GITHUB_STATES, JOB_HOLDS,
  JOB_PHASES, JOB_STATUSES, JOB_STEPS_MAX, JOB_TEXT_MAX, PROVIDERS, PULL_STATUSES, REVIEW_TEXT_MAX, SKIP_REASONS, TASK_STATUSES, isModelOf, isProviderOrder,
} from './constants.js';
import { Start } from './schedule.js';

const ProviderSchema = z.enum(PROVIDERS);
const TaskStatusSchema = z.enum(TASK_STATUSES);

export const Division = z.object({ slug: z.string(), label: z.string(), color: z.string(), order: z.number() });
export type Division = z.infer<typeof Division>;

export const RosterCard = z.object({
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  emoji: z.string(),
  color: z.string(),
  vibe: z.string().nullable(),
  division: z.string(),
});
export type RosterCard = z.infer<typeof RosterCard>;

export const RosterAgent = RosterCard.extend({ persona: z.string() });
export type RosterAgent = z.infer<typeof RosterAgent>;

export const RosterStatus = z.object({
  available: z.boolean(),
  error: z.string().nullable(),
  updatedAt: z.string().nullable(),
});
export type RosterStatus = z.infer<typeof RosterStatus>;

export const HiredAgent = z.object({
  id: z.number(),
  rosterSlug: z.string(),
  division: z.string(),
  nickname: z.string(),
  emoji: z.string(),
  color: z.string(),
  provider: ProviderSchema,
  model: z.string(),
  personaHash: z.string(),
  extraInstructions: z.string(),
  deskIndex: z.number(),
  hiredAt: z.string(),
  firedAt: z.string().nullable(),
  personaUpdateAvailable: z.boolean(),
});
export type HiredAgent = z.infer<typeof HiredAgent>;

export const Department = z.object({
  division: z.string(),
  label: z.string(),
  color: z.string(),
  template: z.string().optional(),
  order: z.number(),
  agentIds: z.array(z.number()),
});
export type Department = z.infer<typeof Department>;

export const Project = z.object({
  id: z.number(),
  name: z.string(),
  folderPath: z.string(),
  brief: z.string(),
  createdAt: z.string(),
  folderExists: z.boolean(),
  hasGit: z.boolean(),
});
export type Project = z.infer<typeof Project>;

export const Task = z.object({
  id: z.number(),
  projectId: z.number(),
  agentId: z.number(),
  instructions: z.string(),
  status: TaskStatusSchema,
  costUsd: z.number(),
  sessionId: z.string().nullable(),
  error: z.string().nullable(),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  currentAction: z.string().nullable(),
  /** The provider the task runs on when it fell back from its agent's (spec §6); null on the agent's own. */
  runningOn: z.string().nullable().optional(),
  /** The automation run that created the task; null for the owner's own tasks. */
  automationRunId: z.number().nullable().optional(),
  /** The job the task is for: a CEO planning task or one of a job's steps; null otherwise. */
  jobId: z.number().nullable().optional(),
  /** The step's index in its job, from 0; null for a planning task and for tasks outside jobs. */
  jobStep: z.number().nullable().optional(),
});
export type Task = z.infer<typeof Task>;

/** `waiting`: the task waits for the Claude plan's reset (P9). */
export const TaskEventKind = z.enum(['said', 'action', 'action_failed', 'approval', 'finished', 'waiting', 'replied', 'provider']);
export type TaskEventKind = z.infer<typeof TaskEventKind>;

export const TaskEvent = z.object({
  id: z.number(),
  taskId: z.number(),
  seq: z.number(),
  at: z.string(),
  kind: TaskEventKind,
  summary: z.string(),
  detail: z.unknown(),
});
export type TaskEvent = z.infer<typeof TaskEvent>;

export const Approval = z.object({
  id: z.number(),
  taskId: z.number(),
  toolName: z.string(),
  input: z.record(z.unknown()),
  summary: z.string(),
  rule: z.number(),
  status: z.enum(['pending', 'approved', 'denied', 'cancelled']),
  note: z.string().nullable(),
  createdAt: z.string(),
  resolvedAt: z.string().nullable(),
});
export type Approval = z.infer<typeof Approval>;

export const ClaudeStatus = z.object({
  state: z.enum(CLAUDE_STATES),
  email: z.string().nullable(),
  plan: z.string().nullable(),
  expiresAt: z.string().nullable(),
  checkedAt: z.string().nullable(),
});
export type ClaudeStatus = z.infer<typeof ClaudeStatus>;

/**
 * The sign-in status as Settings and the plan pill show it. `held` is the refusal that holds the queue although the
 * status check still says signed in (R22): new tasks wait until the owner presses Check again. Otherwise null.
 */
export const ClaudeView = ClaudeStatus.extend({ held: z.string().nullable() });
export type ClaudeView = z.infer<typeof ClaudeView>;

/** One provider's card in Settings: installed, signed in, and whether its engine exists yet. */
export const ProviderStatus = z.object({
  provider: ProviderSchema,
  installed: z.boolean(),
  state: z.enum(CLAUDE_STATES),
  detail: z.string().nullable(),
  checkedAt: z.string().nullable(),
  runnable: z.boolean(),
});
export type ProviderStatus = z.infer<typeof ProviderStatus>;

/** The app's GitHub sign-in. */
export const GitHubStatus = z.object({
  state: z.enum(GITHUB_STATES),
  login: z.string().nullable(),
  /** While signing in: the one-time code, and the page to type it on. */
  code: z.string().nullable(),
  url: z.string().nullable(),
  /** Why the last sign-in didn't work. */
  error: z.string().nullable(),
});
export type GitHubStatus = z.infer<typeof GitHubStatus>;

export const SettingsView = z.object({
  concurrency: z.number(),
  claude: ClaudeView,
  providers: z.array(ProviderStatus),
  providerOrder: z.array(ProviderSchema),
  github: GitHubStatus,
});
export type SettingsView = z.infer<typeof SettingsView>;

/** One rate-limit window of the Claude plan; utilization is a percentage, 0-100. */
export const PlanWindow = z.object({ utilization: z.number(), resetsAt: z.string().nullable() });
export type PlanWindow = z.infer<typeof PlanWindow>;

export const PlanUsage = z.object({
  windows: z.record(z.string(), PlanWindow),
  limitedUntil: z.string().nullable(),
  updatedAt: z.string().nullable(),
});
export type PlanUsage = z.infer<typeof PlanUsage>;

const words = (max?: number) => (max === undefined ? z.string() : z.string().max(max)).refine((v) => v.trim().length > 0, 'Write something');

/** One step of a job: which agent does what, and whether the owner checks it before the next one starts. */
export const JobStep = z.object({
  agentId: z.number().int(),
  instructions: words(),
  checkAfter: z.boolean().default(false),
});
export type JobStep = z.infer<typeof JobStep>;

/** The CEO's plan (CEO spec §5.2). `missing`: roles the CEO suggests hiring. */
export const JobPlan = z.object({ summary: z.string(), steps: z.array(JobStep).min(1).max(JOB_STEPS_MAX), missing: z.array(z.string()) });
export type JobPlan = z.infer<typeof JobPlan>;

/** An approved step with its task: none until the step has started. */
export const JobStepView = JobStep.extend({
  taskId: z.number().nullable(),
  status: TaskStatusSchema.nullable(),
  costUsd: z.number(),
  /** The agent's final message. */
  result: z.string().nullable(),
});
export type JobStepView = z.infer<typeof JobStepView>;

/** One step of an automation. Every step works in the automation's one project (CEO spec §8). */
export const AutomationStep = z.object({ agentId: z.number(), projectId: z.number(), instructions: z.string(), checkAfter: z.boolean() });
export type AutomationStep = z.infer<typeof AutomationStep>;

/** One start of an automation. A skipped run has a `skipReason` and no task; otherwise `status` is its task's. */
export const AutomationRun = z.object({
  id: z.number(),
  automationId: z.number(),
  trigger: z.enum(['schedule', 'manual', 'files', 'pull_request']),
  /** When it should have started. */
  dueAt: z.string(),
  createdAt: z.string(),
  skipReason: z.enum(SKIP_REASONS).nullable(),
  /** How many skips in a row this run stands for. */
  skipCount: z.number(),
  taskId: z.number().nullable(),
  status: TaskStatusSchema.nullable(),
  costUsd: z.number(),
  /** Risky steps that were declined. */
  declined: z.number(),
  /** The agent's last message, shortened. */
  result: z.string().nullable(),
  /** The names of the files it was given; empty for a run that wasn't started for files. */
  files: z.array(z.string()),
  /** The pull request it reviews; null for any other run. */
  pull: z.object({ number: z.number(), title: z.string() }).nullable(),
  /** A multi-step run's job, its status and its steps; null, null and empty for a one-step run. */
  jobId: z.number().nullable(),
  jobStatus: z.enum(JOB_STATUSES).nullable(),
  steps: z.array(JobStepView),
});
export type AutomationRun = z.infer<typeof AutomationRun>;

export const Automation = z.object({
  id: z.number(),
  name: z.string(),
  enabled: z.boolean(),
  start: Start,
  steps: z.array(AutomationStep),
  nextRunAt: z.string().nullable(),
  offReason: z.enum(['agent_fired', 'file_loop']).nullable(),
  lastRun: AutomationRun.nullable(),
  /** The newest task any of its runs created. */
  lastTaskId: z.number().nullable(),
  /** Files in its folder that no run has been given yet; 0 on a schedule. */
  waitingFiles: z.number(),
  /** The GitHub repo it looks for pull requests in ("owner/name"); null until it has looked, and for other starts. */
  repo: z.string().nullable(),
  /** Pull requests waiting for their turn. */
  waitingPulls: z.number(),
  /** Finished reviews the owner hasn't opened. */
  newReviews: z.number(),
  /** One plain sentence about what needs the owner's attention, or null. */
  problem: z.string().nullable(),
});
export type Automation = z.infer<typeof Automation>;

/** A pull request an automation knows, with its newest review (GitHub trigger spec §10). */
export const PullView = z.object({
  id: z.number(),
  repo: z.string(),
  number: z.number(),
  title: z.string(),
  author: z.string(),
  url: z.string(),
  createdAt: z.string(),
  state: z.enum(['open', 'merged', 'closed']),
  status: z.enum(PULL_STATUSES),
  /** Its newest version. Posting names it, so a review isn't posted on a version the owner hasn't heard of. */
  headSha: z.string(),
  /** It has new commits since its newest review. */
  changed: z.boolean(),
  seen: z.boolean(),
  taskId: z.number().nullable(),
  taskStatus: TaskStatusSchema.nullable(),
  postedAt: z.string().nullable(),
  postedUrl: z.string().nullable(),
});
export type PullView = z.infer<typeof PullView>;

/** `text`: the review as Post would send it; null until there is one. */
export const PullReview = PullView.extend({ text: z.string().nullable() });
export type PullReview = z.infer<typeof PullReview>;

export const Job = z.object({
  id: z.number(),
  projectId: z.number(),
  /** The owner's words; null for a scheduled pipeline's run. */
  text: z.string().nullable(),
  automationRunId: z.number().nullable(),
  phase: z.enum(JOB_PHASES),
  status: z.enum(JOB_STATUSES),
  hold: z.enum(JOB_HOLDS).nullable(),
  /** The CEO's latest plan, while there is one to approve or after approval. */
  plan: JobPlan.nullable(),
  question: z.string().nullable(),
  /** Why the CEO's answer couldn't be read. */
  planError: z.string().nullable(),
  /** The approved steps; empty before approval. */
  steps: z.array(JobStepView),
  /** The index of the step that started last; null before the first. */
  currentStep: z.number().nullable(),
  planningTaskId: z.number().nullable(),
  /** Everything the job's tasks cost, planning included. */
  costUsd: z.number(),
  createdAt: z.string(),
  approvedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
});
export type Job = z.infer<typeof Job>;

export const StateSnapshot = z.object({
  team: z.array(HiredAgent),
  departments: z.array(Department),
  divisions: z.array(Division),
  projects: z.array(Project),
  tasks: z.array(Task),
  approvals: z.array(Approval),
  automations: z.array(Automation),
  /** Every job not done or ended, and the newest finished CEO jobs. */
  jobs: z.array(Job),
  /** Whether this server starts automations on time. Only the desktop app does; elsewhere the owner starts them. */
  schedulesRun: z.boolean(),
  /** Whether a run without internet can still use commands on this computer (file triggers spec §8.1). */
  offlineCommands: z.boolean(),
  settings: SettingsView,
  todaySpendUsd: z.number(),
  roster: RosterStatus,
  planUsage: PlanUsage,
});
export type StateSnapshot = z.infer<typeof StateSnapshot>;

// Request bodies

export const HireBody = z.object({
  slug: z.string(),
  nickname: z.string().min(1).optional(),
  department: z.string().trim().min(1).max(60).optional(),
  provider: ProviderSchema.default('claude'),
  /** Left out, the server takes the provider's default model. */
  model: z.string().optional(),
  extraInstructions: z.string().default(''),
}).refine((b) => b.model === undefined || isModelOf(b.provider, b.model), { message: "That model isn't one of the provider's", path: ['model'] });
export type HireBody = z.infer<typeof HireBody>;

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a 6-digit hex code');
const DepartmentTemplateSchema = z.enum(DEPARTMENT_TEMPLATES);

export const CreateDepartmentBody = z.object({
  label: z.string().trim().min(1).max(40),
  template: DepartmentTemplateSchema.default('default'),
  color: hexColor.optional(),
});
export type CreateDepartmentBody = z.infer<typeof CreateDepartmentBody>;

export const EditDepartmentBody = z.object({
  label: z.string().trim().min(1).max(40).optional(),
  template: DepartmentTemplateSchema.optional(),
  color: hexColor.optional(),
  order: z.number().int().min(0).optional(),
});
export type EditDepartmentBody = z.infer<typeof EditDepartmentBody>;

export const EditAgentBody = z.object({
  nickname: z.string().min(1).optional(),
  provider: ProviderSchema.optional(),
  /** Checked against the provider the agent ends up with, on the server. */
  model: z.string().optional(),
  extraInstructions: z.string().optional(),
});
export type EditAgentBody = z.infer<typeof EditAgentBody>;

export const CreateProjectBody = z.object({
  name: z.string().min(1),
  folderPath: z.string().min(1),
  brief: z.string().default(''),
});
export type CreateProjectBody = z.infer<typeof CreateProjectBody>;

export const EditProjectBody = z.object({
  name: z.string().min(1).optional(),
  folderPath: z.string().min(1).optional(),
  brief: z.string().optional(),
});
export type EditProjectBody = z.infer<typeof EditProjectBody>;

export const CreateTaskBody = z.object({
  agentId: z.number().int(),
  projectId: z.number().int(),
  instructions: z.string().min(1),
});
export type CreateTaskBody = z.infer<typeof CreateTaskBody>;

const automationName = z.string().trim().min(1).max(AUTOMATION_NAME_MAX);
/** A step of an automation: a task, and whether the owner checks it before the next one (never after the last). */
export const AutomationStepBody = CreateTaskBody.extend({ checkAfter: z.boolean().optional() });
/** 1 to 6 steps, all in one project (CEO spec §8). */
const automationSteps = z
  .array(AutomationStepBody)
  .min(1)
  .max(JOB_STEPS_MAX)
  .refine((steps) => steps.every((x) => x.projectId === steps[0]!.projectId), 'Every step works in one project.');

export const CreateAutomationBody = z.object({
  name: automationName,
  start: Start,
  steps: automationSteps,
  enabled: z.boolean().default(true),
});
export type CreateAutomationBody = z.infer<typeof CreateAutomationBody>;

export const EditAutomationBody = z
  .object({
    name: automationName.optional(),
    start: Start.optional(),
    steps: automationSteps.optional(),
    enabled: z.boolean().optional(),
  })
  .strict();
export type EditAutomationBody = z.infer<typeof EditAutomationBody>;

export const PostReviewBody = z.object({ text: words(REVIEW_TEXT_MAX), headSha: z.string().min(1) });
export type PostReviewBody = z.infer<typeof PostReviewBody>;

export const CreateJobBody = z.object({ projectId: z.number().int(), text: words(JOB_TEXT_MAX) });
export type CreateJobBody = z.infer<typeof CreateJobBody>;

export const JobReplyBody = z.object({ text: words(JOB_TEXT_MAX) });
export type JobReplyBody = z.infer<typeof JobReplyBody>;

const jobSteps = z.array(JobStep).min(1).max(JOB_STEPS_MAX);
export const JobStepsBody = z.object({ steps: jobSteps });
export type JobStepsBody = z.infer<typeof JobStepsBody>;

export const ContinueJobBody = z.object({ steps: jobSteps.optional() });
export type ContinueJobBody = z.infer<typeof ContinueJobBody>;

export const ReplyBody = z.object({ text: z.string().min(1) });
export type ReplyBody = z.infer<typeof ReplyBody>;

/** Nothing to send: a run that continues gets a fresh step limit (no-budgets spec §3). */
export const ResumeBody = z.object({});
export type ResumeBody = z.infer<typeof ResumeBody>;

export const ApprovalDecisionBody = z.object({
  decision: z.enum(['approve', 'deny']),
  note: z.string().optional(),
});
export type ApprovalDecisionBody = z.infer<typeof ApprovalDecisionBody>;

// Strict: any unknown field, an old `apiKey` included, is a 400 (P18).
export const SettingsPutBody = z
  .object({
    concurrency: z.number().int().min(CONCURRENCY_MIN).max(CONCURRENCY_MAX).optional(),
    providerOrder: z.array(ProviderSchema).refine(isProviderOrder, 'Name every provider exactly once').optional(),
  })
  .strict();
export type SettingsPutBody = z.infer<typeof SettingsPutBody>;
