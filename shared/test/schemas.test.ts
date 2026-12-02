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
} from '../src/index.js';

describe('shared schemas', () => {
  it('allows exactly three models', () => expect([...MODELS]).toEqual(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']));
  it('HireBody defaults the model', () => expect(HireBody.parse({ slug: 'x' }).model).toBe('claude-opus-5-5'));
  it('CreateTaskBody rejects empty instructions', () =>
    expect(CreateTaskBody.safeParse({ agentId: 1, projectId: 1, instructions: '' }).success).toBe(false));
  it('M9: SettingsPutBody trims the API key and needs at least 20 characters', () => {
    for (const apiKey of ['   ', 'x', `  ${'k'.repeat(19)}  `]) expect(SettingsPutBody.safeParse({ apiKey }).success).toBe(false);
    expect(SettingsPutBody.parse({ apiKey: `  ${'k'.repeat(20)}\n` }).apiKey).toBe('k'.repeat(20));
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
});
