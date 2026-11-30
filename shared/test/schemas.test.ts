import { describe, it, expect } from 'vitest';
import { MODELS, HireBody, CreateTaskBody, SettingsPutBody, ApprovalDecisionBody } from '../src/index.js';

describe('shared schemas', () => {
  it('allows exactly three models', () => expect([...MODELS]).toEqual(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']));
  it('HireBody defaults the model', () => expect(HireBody.parse({ slug: 'x' }).model).toBe('claude-opus-5-5'));
  it('CreateTaskBody rejects empty instructions', () =>
    expect(CreateTaskBody.safeParse({ agentId: 1, projectId: 1, instructions: '' }).success).toBe(false));
  it('SettingsPutBody accepts concurrency 1-4 and rejects 5', () => {
    for (const c of [1, 4]) expect(SettingsPutBody.safeParse({ concurrency: c }).success).toBe(true);
    expect(SettingsPutBody.safeParse({ concurrency: 5 }).success).toBe(false);
  });
  it('ApprovalDecisionBody only takes approve|deny', () =>
    expect(ApprovalDecisionBody.safeParse({ decision: 'maybe' }).success).toBe(false));
});
