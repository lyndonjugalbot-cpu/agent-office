import { RESULTS_MAX, RESULT_PART_MAX } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { buildHandover, isBlocked, stepNote } from '../../src/jobs/handover.js';

describe('stepNote', () => {
  it('tells a middle step about the next agent and the BLOCKED: line', () => {
    expect(stepNote(1, 3)).toBe(
      'This is step 2 of 3 of a job, and the owner may not be watching. If an action is declined, carry on without it. '
      + 'Another agent does the next step and sees only the project folder and your final message. '
      + 'End with what you did, which files you changed, and what is left to do. '
      + "Don't end with a question: make a sensible choice and say what you chose. "
      + 'If the work can\'t go on, start your final message with "BLOCKED:" and give the reason.',
    );
  });
  it('leaves the next agent out of the last step', () => {
    expect(stepNote(2, 3)).toMatch(/^This is step 3 of 3 of a job/);
    expect(stepNote(2, 3)).not.toContain('Another agent');
    expect(stepNote(0, 1)).not.toContain('Another agent');
  });
});

describe('isBlocked', () => {
  it.each([
    ['BLOCKED: the tests need a database', true],
    ['blocked: no access', true],
    ['  **BLOCKED:** missing key', true],
    ['**Blocked**: missing key', true],
    ['> ## BLOCKED : no folder', true],
    ['- `BLOCKED:` x', true],
    ['Unblocked: all fine', false],
    ['I was blocked: then fixed it', false],
    ['Blocked by nothing, all done', false],
    ['Done. Nothing is BLOCKED: really', false],
    ['', false],
  ])('%j is blocked: %s', (message, want) => expect(isBlocked(message)).toBe(want));
  it('treats no message as not blocked', () => expect(isBlocked(null)).toBe(false));
});

describe('buildHandover', () => {
  it('gives the first step the job and the note only', () => {
    const h = buildHandover({ text: 'Build a contact page', results: [], index: 0, total: 2 });
    expect(h).toBe(`The job, in the owner's words:\nBuild a contact page\n\n${stepNote(0, 2)}`);
  });

  it('gives a later step every earlier result in order, the folder line and the note', () => {
    const h = buildHandover({
      text: 'Build it',
      results: [{ agent: 'Maya', message: 'Planned the page in PLAN.md.' }, { agent: 'Leo', message: null }],
      index: 2, total: 3,
    });
    expect(h).toBe([
      "The job, in the owner's words:\nBuild it",
      'What the earlier steps did:',
      'Step 1, Maya:\nPlanned the page in PLAN.md.',
      'Step 2, Leo:\n(No final message.)',
      'Their files are in the project folder.',
      stepNote(2, 3),
    ].join('\n\n'));
  });

  it('leaves the job out of a scheduled pipeline', () => {
    const h = buildHandover({ text: null, results: [{ agent: 'Maya', message: 'Done.' }], index: 1, total: 2 });
    expect(h.startsWith('What the earlier steps did:')).toBe(true);
  });

  it('cuts a long result to its limit and says so', () => {
    const h = buildHandover({ text: 'x', results: [{ agent: 'Maya', message: 'a'.repeat(RESULT_PART_MAX + 500) }], index: 1, total: 2 });
    expect(h).toContain(`${'a'.repeat(RESULT_PART_MAX)}… (cut short)`);
    expect(h).not.toContain('a'.repeat(RESULT_PART_MAX + 1));
  });

  it('keeps the newest results within the total and says how many were left out', () => {
    const long = (c: string) => c.repeat(RESULT_PART_MAX);
    const results = ['a', 'b', 'c', 'd', 'e'].map((c, i) => ({ agent: `A${i + 1}`, message: long(c) }));
    const h = buildHandover({ text: 'x', results, index: 5, total: 6 });
    expect(h).not.toContain('Step 1, A1');
    expect(h).not.toContain('Step 2, A2');
    expect(h).toContain('(2 earlier results left out to keep this short.)');
    expect(h.indexOf('Step 3, A3')).toBeLessThan(h.indexOf('Step 5, A5'));
    const kept = results.slice(2).reduce((n, r) => n + r.message.length, 0);
    expect(kept).toBeLessThanOrEqual(RESULTS_MAX);
  });

  it('says one result in the singular', () => {
    const results = [{ agent: 'A', message: 'a'.repeat(RESULT_PART_MAX) }, ...Array(3).fill({ agent: 'B', message: 'b'.repeat(RESULT_PART_MAX) })];
    expect(buildHandover({ text: 'x', results, index: 4, total: 5 })).toContain('(1 earlier result left out to keep this short.)');
  });
});
