import { describe, it, expect } from 'vitest';
import {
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
} from '../src/index.js';

describe('shared schemas', () => {
  it('allows exactly three models', () => expect([...MODELS]).toEqual(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']));
  it('Claude\'s default model is Opus', () => expect(DEFAULT_MODELS.claude).toBe('claude-opus-5-5'));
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
