import { describe, expect, it } from 'vitest';
import { buildCeoBriefing, parsePlan, type TeamLine } from '../../src/ceo/plan.js';

const team = [{ id: 4, nickname: 'Maya' }, { id: 7, nickname: 'Leo' }, { id: 9, nickname: 'Sam' }, { id: 10, nickname: 'sam' }];
const fence = (body: string, lang = 'json') => `\`\`\`${lang}\n${body}\n\`\`\``;
const plan = (steps: unknown[], extra: Record<string, unknown> = {}) => JSON.stringify({ summary: 'A contact page.', steps, missing: [], ...extra });
const step = (agent: unknown, o: Record<string, unknown> = {}) => ({ agent, instructions: 'Do the work', budgetUsd: 2, checkAfter: false, ...o });

describe('parsePlan', () => {
  it('reads a plan naming agents by number, numeric text or nickname in any case', () => {
    const r = parsePlan(`Here is my plan.\n\n${fence(plan([step(4, { checkAfter: true }), step('7'), step('MAYA')]))}`, team);
    expect(r).toEqual({
      kind: 'plan',
      plan: {
        summary: 'A contact page.',
        steps: [
          { agentId: 4, instructions: 'Do the work', budgetUsd: 2, checkAfter: true },
          { agentId: 7, instructions: 'Do the work', budgetUsd: 2, checkAfter: false },
          { agentId: 4, instructions: 'Do the work', budgetUsd: 2, checkAfter: false },
        ],
        missing: [],
      },
    });
  });

  it('reads the last readable block, with prose after it and any or no language tag', () => {
    const first = fence(plan([step(4)]));
    const last = fence(plan([step(7)]), 'JSON');
    expect(parsePlan(`${first}\nThen I changed my mind:\n${last}\nLet me know.`, team)).toMatchObject({ kind: 'plan', plan: { steps: [{ agentId: 7 }] } });
    expect(parsePlan(fence(plan([step(7)]), ''), team)).toMatchObject({ kind: 'plan' });
    expect(parsePlan(`${fence(plan([step(4)]))}\n${fence('{ not json')}`, team)).toMatchObject({ kind: 'plan', plan: { steps: [{ agentId: 4 }] } });
    expect(parsePlan(`${fence(plan([step(4)]))}\n${fence('echo hi', 'bash')}`, team)).toMatchObject({ kind: 'plan' });
  });

  it('keeps the missing roles and fills in what was left out', () => {
    const r = parsePlan(fence(JSON.stringify({ steps: [{ agent: 4, instructions: 'x', budgetUsd: 1 }], missing: ['A tester'] })), team);
    expect(r).toEqual({ kind: 'plan', plan: { summary: '', steps: [{ agentId: 4, instructions: 'x', budgetUsd: 1, checkAfter: false }], missing: ['A tester'] } });
  });

  it('never asks the owner to check after the last step', () => {
    const r = parsePlan(fence(plan([step(4, { checkAfter: true }), step(7, { checkAfter: true })])), team);
    expect(r.kind === 'plan' && r.plan.steps.map((s) => s.checkAfter)).toEqual([true, false]);
  });

  it('reads a block whose text holds three backticks', () => {
    const r = parsePlan(fence(plan([step(4, { instructions: 'Wrap the code in ```js fences.' })])), team);
    expect(r).toMatchObject({ kind: 'plan', plan: { steps: [{ instructions: 'Wrap the code in ```js fences.' }] } });
  });

  it("says why a json block couldn't be read", () => {
    const r = parsePlan(fence('{ "steps": [ }'), team);
    expect(r.kind === 'error' && r.error).toMatch(/^Your json block couldn't be read: /);
  });

  it('reads a question', () => {
    expect(parsePlan(`I need to know one thing.\n${fence('{ "question": "Email or a file?" }')}`, team)).toEqual({ kind: 'question', text: 'Email or a file?' });
  });

  it.each([
    ['no block', 'I will plan it soon.', /one json block/],
    ['no message', null, /one json block/],
    ['an unknown agent', fence(plan([step('Zed')])), /Step 1 names "Zed", who isn't on the team/],
    ['an unknown number', fence(plan([step(99)])), /Step 1 names "99", who isn't on the team/],
    ['two agents with one nickname', fence(plan([step(4), step('Sam')])), /Step 2 names "Sam", and more than one agent has that nickname/],
    ['no steps', fence(plan([])), /1 to 6 steps/],
    ['seven steps', fence(plan(Array(7).fill(step(4)))), /1 to 6 steps/],
    ['a budget too small', fence(plan([step(4, { budgetUsd: 0.01 })])), /Step 1's budget/],
    ['a budget too big', fence(plan([step(4, { budgetUsd: 500 })])), /Step 1's budget/],
    ['a missing budget', fence(JSON.stringify({ summary: '', steps: [{ agent: 4, instructions: 'x' }] })), /Step 1's budget/],
    ['empty instructions', fence(plan([step(4, { instructions: '  ' })])), /Step 1 has no instructions/],
    ['an empty question', fence('{ "question": " " }'), /one json block/],
    ['an array', fence('[1, 2]'), /one json block/],
  ])('explains %s', (_, message, why) => {
    const r = parsePlan(message, team);
    expect(r.kind).toBe('error');
    expect(r.kind === 'error' && r.error).toMatch(why);
  });
});

describe('buildCeoBriefing', () => {
  const lines: TeamLine[] = [
    { id: 4, nickname: 'Maya', department: 'Design', role: 'UI Designer: makes interfaces', provider: 'claude' },
    { id: 7, nickname: 'Leo', department: 'Engineering', role: 'Frontend Developer: builds pages', provider: 'chatgpt' },
  ];
  it('lists the team with numbers, departments, roles and who can go online', () => {
    const b = buildCeoBriefing(lines, 5);
    expect(b).toContain('- 4 · Maya · Design · UI Designer: makes interfaces · Claude');
    expect(b).toContain("- 7 · Leo · Engineering · Frontend Developer: builds pages · ChatGPT, can't go online");
  });
  it('gives the rules with the owner\'s usual budget and both answer formats', () => {
    const b = buildCeoBriefing(lines, 5);
    expect(b).toContain('1 to 6 steps');
    expect(b).toContain('$0.10 to $100');
    expect(b).toContain('$5 is the usual choice');
    expect(b).toContain('"question"');
    expect(b).toContain('"checkAfter"');
    expect(b).toContain('```json');
  });
  it('says when nobody is hired yet', () => {
    expect(buildCeoBriefing([], 5)).toContain('Nobody is on the team yet');
  });
});
