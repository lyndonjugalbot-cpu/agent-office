import { z } from 'zod';
import {
  AUTOMATION_NAME_MAX, BUDGET_MAX_USD, CLAUDE_STATES, BUDGET_MIN_USD, CONCURRENCY_MAX, CONCURRENCY_MIN, DEPARTMENT_TEMPLATES, PROVIDERS,
  SKIP_REASONS, TASK_STATUSES, isModelOf, isProviderOrder,
} from './constants.js';
import { Schedule } from './schedule.js';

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
  budgetUsd: z.number(),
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

export const SettingsView = z.object({
  defaultBudgetUsd: z.number(),
  concurrency: z.number(),
  claude: ClaudeView,
  providers: z.array(ProviderStatus),
  providerOrder: z.array(ProviderSchema),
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

export const AutomationStep = z.object({ agentId: z.number(), projectId: z.number(), instructions: z.string(), budgetUsd: z.number() });
export type AutomationStep = z.infer<typeof AutomationStep>;

/** One start of an automation. A skipped run has a `skipReason` and no task; otherwise `status` is its task's. */
export const AutomationRun = z.object({
  id: z.number(),
  automationId: z.number(),
  trigger: z.enum(['schedule', 'manual']),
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
});
export type AutomationRun = z.infer<typeof AutomationRun>;

export const Automation = z.object({
  id: z.number(),
  name: z.string(),
  enabled: z.boolean(),
  schedule: Schedule,
  steps: z.array(AutomationStep),
  nextRunAt: z.string().nullable(),
  offReason: z.enum(['agent_fired']).nullable(),
  lastRun: AutomationRun.nullable(),
  /** The newest task any of its runs created. */
  lastTaskId: z.number().nullable(),
  /** One plain sentence about what needs the owner's attention, or null. */
  problem: z.string().nullable(),
});
export type Automation = z.infer<typeof Automation>;

export const StateSnapshot = z.object({
  team: z.array(HiredAgent),
  departments: z.array(Department),
  divisions: z.array(Division),
  projects: z.array(Project),
  tasks: z.array(Task),
  approvals: z.array(Approval),
  automations: z.array(Automation),
  /** Whether this server starts automations on time. Only the desktop app does; elsewhere the owner starts them. */
  schedulesRun: z.boolean(),
  settings: SettingsView,
  todaySpendUsd: z.number(),
  roster: RosterStatus,
  planUsage: PlanUsage,
});
export type StateSnapshot = z.infer<typeof StateSnapshot>;

// Request bodies
const money = z.number().min(BUDGET_MIN_USD).max(BUDGET_MAX_USD);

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
  budgetUsd: money.optional(),
});
export type CreateTaskBody = z.infer<typeof CreateTaskBody>;

const automationName = z.string().trim().min(1).max(AUTOMATION_NAME_MAX);
/** Exactly one step until pipelines exist. */
const automationSteps = z.array(CreateTaskBody).length(1);

export const CreateAutomationBody = z.object({
  name: automationName,
  schedule: Schedule,
  steps: automationSteps,
  enabled: z.boolean().default(true),
});
export type CreateAutomationBody = z.infer<typeof CreateAutomationBody>;

export const EditAutomationBody = z
  .object({
    name: automationName.optional(),
    schedule: Schedule.optional(),
    steps: automationSteps.optional(),
    enabled: z.boolean().optional(),
  })
  .strict();
export type EditAutomationBody = z.infer<typeof EditAutomationBody>;

export const ReplyBody = z.object({ text: z.string().min(1) });
export type ReplyBody = z.infer<typeof ReplyBody>;

export const ResumeBody = z.object({ extraBudgetUsd: money.optional() });
export type ResumeBody = z.infer<typeof ResumeBody>;

export const ApprovalDecisionBody = z.object({
  decision: z.enum(['approve', 'deny']),
  note: z.string().optional(),
});
export type ApprovalDecisionBody = z.infer<typeof ApprovalDecisionBody>;

// Strict: any unknown field, an old `apiKey` included, is a 400 (P18).
export const SettingsPutBody = z
  .object({
    defaultBudgetUsd: money.optional(),
    concurrency: z.number().int().min(CONCURRENCY_MIN).max(CONCURRENCY_MAX).optional(),
    providerOrder: z.array(ProviderSchema).refine(isProviderOrder, 'Name every provider exactly once').optional(),
  })
  .strict();
export type SettingsPutBody = z.infer<typeof SettingsPutBody>;
