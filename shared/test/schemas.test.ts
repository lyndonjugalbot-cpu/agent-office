import { describe, it, expect } from 'vitest';
import { PostReviewBody,
  CreateJobBody,
  JobStepsBody,
  ContinueJobBody,
  JOB_TEXT_MAX,
  JOB_STEPS_MAX,
  MODELS,
  CONCURRENCY_MIN,
  CONCURRENCY_MAX,
  HireBody,
  CreateTaskBody,
  EditProjectBody,
  SettingsPutBody,
  ApprovalDecisionBody,
  DEFAULT_MODELS,
  CreateDepartmentBody,
  EditDepartmentBody,
  DEPARTMENT_TEMPLATES,
  DEPARTMENT_TEMPLATE_LABELS,
  CreateAutomationBody,
  EditAutomationBody,
  AutomationStepBody,
  JobStep,
  ResumeBody,
  RUN_STEP_LIMIT,
  TASK_STATUSES,
  RESUMABLE_STATUSES,
} from '../src/index.js';

describe('shared schemas', () => {
  it('offers the newest Claude models first, and the ones before them', () =>
    expect([...MODELS]).toEqual(['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-opus-5-5', 'claude-sonnet-5-5']));
  it('Claude\'s default model is Opus', () => expect(DEFAULT_MODELS.claude).toBe('claude-opus-5-6'));
  it('CreateTaskBody rejects empty instructions', () =>
    expect(CreateTaskBody.safeParse({ agentId: 1, projectId: 1, instructions: '' }).success).toBe(false));
  it('M9: SettingsPutBody rejects an apiKey field', () => {
    expect(SettingsPutBody.safeParse({ apiKey: 'sk-ant-api03-' + 'x'.repeat(20) }).success).toBe(false);
    expect(SettingsPutBody.safeParse({ concurrency: 2 }).success).toBe(true);
  });
  it('SettingsPutBody accepts concurrency 1-4 and rejects 5', () => {
    for (const c of [1, 4]) expect(SettingsPutBody.safeParse({ concurrency: c }).success).toBe(true);
    expect(SettingsPutBody.safeParse({ concurrency: 5 }).success).toBe(false);
  });
  it('SettingsPutBody concurrency bounds follow CONCURRENCY_MIN/MAX', () => {
    for (const c of [CONCURRENCY_MIN, CONCURRENCY_MAX]) expect(SettingsPutBody.safeParse({ concurrency: c }).success).toBe(true);
    for (const c of [CONCURRENCY_MIN - 1, CONCURRENCY_MAX + 1]) expect(SettingsPutBody.safeParse({ concurrency: c }).success).toBe(false);
  });
  it('HireBody nickname is optional but rejects an empty string', () => {
    expect(HireBody.safeParse({ slug: 'x' }).success).toBe(true);
    expect(HireBody.safeParse({ slug: 'x', nickname: 'Ada' }).success).toBe(true);
    expect(HireBody.safeParse({ slug: 'x', nickname: '' }).success).toBe(false);
  });
  it('EditProjectBody rejects an empty name or folderPath', () => {
    expect(EditProjectBody.safeParse({}).success).toBe(true);
    expect(EditProjectBody.safeParse({ name: '' }).success).toBe(false);
    expect(EditProjectBody.safeParse({ folderPath: '' }).success).toBe(false);
  });
  it('ApprovalDecisionBody only takes approve|deny', () =>
    expect(ApprovalDecisionBody.safeParse({ decision: 'maybe' }).success).toBe(false));
  it('CreateDepartmentBody validates label, template, and hex color', () => {
    expect(CreateDepartmentBody.parse({ label: 'Growth Lab' })).toEqual({ label: 'Growth Lab', template: 'default' });
    expect(CreateDepartmentBody.parse({ label: 'Growth Lab', template: 'marketing', color: '#c65d7b' })).toEqual({
      label: 'Growth Lab', template: 'marketing', color: '#c65d7b',
    });
    expect(CreateDepartmentBody.safeParse({ label: '   ' }).success).toBe(false);
    expect(CreateDepartmentBody.safeParse({ label: 'Lab', color: 'red' }).success).toBe(false);
    expect(CreateDepartmentBody.safeParse({ label: 'Lab', template: 'unknown' }).success).toBe(false);
  });
  it('EditDepartmentBody accepts partial updates and rejects unknown templates', () => {
    expect(EditDepartmentBody.safeParse({ label: 'Renamed', template: 'engineering' }).success).toBe(true);
    expect(EditDepartmentBody.safeParse({ template: 'nope' }).success).toBe(false);
    expect(DEPARTMENT_TEMPLATES.every((t) => typeof DEPARTMENT_TEMPLATE_LABELS[t] === 'string')).toBe(true);
  });
  it('HireBody accepts an optional department', () => {
    expect(HireBody.safeParse({ slug: 'x', department: 'growth-lab' }).success).toBe(true);
    expect(HireBody.safeParse({ slug: 'x', department: '   ' }).success).toBe(false);
  });
});

describe('automation bodies', () => {
  const step = { agentId: 1, projectId: 1, instructions: 'Write the report' };
  const body = { name: ' Daily report ', start: { kind: 'daily', time: '09:00' }, steps: [step] };

  it('trims the name, and is on unless told otherwise', () =>
    expect(CreateAutomationBody.parse(body)).toEqual({ ...body, name: 'Daily report', enabled: true }));
  it('takes 1 to 6 steps, all in one project, each checked or not', () => {
    expect(CreateAutomationBody.safeParse({ ...body, steps: [] }).success).toBe(false);
    expect(CreateAutomationBody.safeParse({ ...body, steps: [step, step] }).success).toBe(true);
    expect(CreateAutomationBody.safeParse({ ...body, steps: Array.from({ length: 7 }, () => step) }).success).toBe(false);
    expect(CreateAutomationBody.safeParse({ ...body, steps: [step, { ...step, projectId: 2 }] }).success).toBe(false);
    expect(EditAutomationBody.safeParse({ steps: [step, { ...step, projectId: 2 }] }).success).toBe(false);
    expect(EditAutomationBody.parse({ steps: [{ ...step, checkAfter: true }, step] }).steps![0]!.checkAfter).toBe(true);
  });
  it('takes a name of 1 to 80 characters', () => {
    expect(CreateAutomationBody.safeParse({ ...body, name: 'x'.repeat(80) }).success).toBe(true);
    expect(CreateAutomationBody.safeParse({ ...body, name: 'x'.repeat(81) }).success).toBe(false);
    expect(CreateAutomationBody.safeParse({ ...body, name: '   ' }).success).toBe(false);
  });
  it('needs instructions', () => {
    expect(CreateAutomationBody.safeParse({ ...body, steps: [{ ...step, instructions: '' }] }).success).toBe(false);
  });
  it('starts from a folder of files as well as on a schedule', () => {
    const start = { kind: 'files', folder: 'Inbox', internet: false };
    expect(CreateAutomationBody.parse({ ...body, start: { ...start, folder: 'Inbox/' } }).start).toEqual(start);
    expect(EditAutomationBody.parse({ start })).toEqual({ start });
    expect(CreateAutomationBody.safeParse({ ...body, start: { ...start, folder: '../Inbox' } }).success).toBe(false);
  });
  it('an edit takes any of the fields, never fills one in, and rejects unknown ones', () => {
    expect(EditAutomationBody.parse({ name: 'New' })).toEqual({ name: 'New' });
    expect(EditAutomationBody.parse({ enabled: false })).toEqual({ enabled: false });
    expect(EditAutomationBody.safeParse({ nextRunAt: null }).success).toBe(false);
  });
});

describe('jobs', () => {
  const step = { agentId: 2, instructions: 'Build it', checkAfter: false };
  it('take a project and 1 to 4,000 characters of text', () => {
    expect(CreateJobBody.safeParse({ projectId: 1, text: 'x' }).success).toBe(true);
    expect(CreateJobBody.safeParse({ projectId: 1, text: '' }).success).toBe(false);
    expect(CreateJobBody.safeParse({ projectId: 1, text: '   ' }).success).toBe(false);
    expect(CreateJobBody.safeParse({ projectId: 1, text: 'x'.repeat(JOB_TEXT_MAX + 1) }).success).toBe(false);
  });
  it('take 1 to 6 steps', () => {
    expect(JobStepsBody.safeParse({ steps: [step] }).success).toBe(true);
    expect(JobStepsBody.safeParse({ steps: [] }).success).toBe(false);
    expect(JobStepsBody.safeParse({ steps: Array(JOB_STEPS_MAX + 1).fill(step) }).success).toBe(false);
    expect(JobStepsBody.safeParse({ steps: [{ ...step, instructions: ' ' }] }).success).toBe(false);
    expect(JobStepsBody.parse({ steps: [{ agentId: 2, instructions: 'x' }] }).steps[0]!.checkAfter).toBe(false);
  });
  it('continue with or without new steps', () => {
    expect(ContinueJobBody.safeParse({}).success).toBe(true);
    expect(ContinueJobBody.safeParse({ steps: [step] }).success).toBe(true);
  });
});

describe('no budgets', () => {
  it('a task body that still sends a budget is accepted and the budget dropped', () =>
    expect(CreateTaskBody.parse({ agentId: 1, projectId: 2, instructions: 'x', budgetUsd: 5 })).toEqual({ agentId: 1, projectId: 2, instructions: 'x' }));
  it('job and automation steps drop a budget', () => {
    expect(JobStep.parse({ agentId: 1, instructions: 'x', budgetUsd: 1000 })).toEqual({ agentId: 1, instructions: 'x', checkAfter: false });
    expect(AutomationStepBody.parse({ agentId: 1, projectId: 2, instructions: 'x', budgetUsd: 5 })).not.toHaveProperty('budgetUsd');
  });
  it('resume takes no extra budget', () => expect(ResumeBody.parse({ extraBudgetUsd: 3 })).toEqual({}));
  it('settings refuse a default budget', () => expect(SettingsPutBody.safeParse({ defaultBudgetUsd: 5 }).success).toBe(false));
  it('one step limit and the renamed status', () => {
    expect(RUN_STEP_LIMIT).toBe(60);
    expect(TASK_STATUSES).toContain('limit_reached');
    expect((TASK_STATUSES as readonly string[]).includes('budget_reached')).toBe(false);
    expect(RESUMABLE_STATUSES).toEqual(['failed', 'stopped', 'limit_reached', 'interrupted']);
  });
});

describe('reviews', () => {
  it('a review to post has words, at most what GitHub takes, and the version it was written for', () => {
    expect(PostReviewBody.parse({ text: 'Looks good.', headSha: 'abc' })).toEqual({ text: 'Looks good.', headSha: 'abc' });
    expect(PostReviewBody.safeParse({ text: '  ', headSha: 'abc' }).success).toBe(false);
    expect(PostReviewBody.safeParse({ text: 'x'.repeat(65_536), headSha: 'abc' }).success).toBe(true);
    expect(PostReviewBody.safeParse({ text: 'x'.repeat(65_537), headSha: 'abc' }).success).toBe(false);
    expect(PostReviewBody.safeParse({ text: 'x' }).success).toBe(false);
  });
});
