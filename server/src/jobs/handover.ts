import { RESULTS_MAX, RESULT_PART_MAX } from '@agent-office/shared';

/** What every step of a job is told (CEO spec §7.2). `index` counts from 0. */
export function stepNote(index: number, total: number): string {
  const last = index === total - 1;
  return [
    `This is step ${index + 1} of ${total} of a job, and the owner may not be watching.`,
    'If an action is declined, carry on without it.',
    ...(last ? [] : ['Another agent does the next step and sees only the project folder and your final message.']),
    'End with what you did, which files you changed, and what is left to do.',
    "Don't end with a question: make a sensible choice and say what you chose.",
    'If the work can\'t go on, start your final message with "BLOCKED:" and give the reason.',
  ].join(' ');
}

/** Whether a final message says the work can't go on: it starts with BLOCKED:, in any case, after any Markdown marks. */
export function isBlocked(message: string | null): boolean {
  return message !== null && /^[\s*_#>`~-]*blocked[\s*_`~]*:/i.test(message);
}

const cut = (message: string | null): string => {
  if (message === null) return '(No final message.)';
  return message.length > RESULT_PART_MAX ? `${message.slice(0, RESULT_PART_MAX)}… (cut short)` : message;
};

/**
 * What a job's step hears besides its own instructions (CEO spec §7.1): the job, the earlier steps' final messages
 * (newest kept first within RESULTS_MAX), where their files are, and the note. Built once, when the step's task is made.
 */
export function buildHandover(h: { text: string | null; results: { agent: string; message: string | null }[]; index: number; total: number }): string {
  const parts: string[] = [];
  if (h.text !== null) parts.push(`The job, in the owner's words:\n${h.text}`);
  if (h.results.length) {
    const kept: string[] = [];
    let size = 0;
    let first = h.results.length;
    for (let i = h.results.length - 1; i >= 0; i--) {
      const body = cut(h.results[i]!.message);
      if (size + body.length > RESULTS_MAX) break;
      size += body.length;
      kept.unshift(`Step ${i + 1}, ${h.results[i]!.agent}:\n${body}`);
      first = i;
    }
    parts.push('What the earlier steps did:');
    if (first > 0) parts.push(`(${first} earlier result${first === 1 ? '' : 's'} left out to keep this short.)`);
    parts.push(...kept, 'Their files are in the project folder.');
  }
  parts.push(stepNote(h.index, h.total));
  return parts.join('\n\n');
}
