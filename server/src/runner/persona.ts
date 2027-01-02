import type { AgentRow, TaskRow } from '../store/types.js';

/** `review`: the agent reviews a pull request, so it only reads and its last message is the review (GitHub trigger spec §8). */
export function buildPersonaBlock(agent: AgentRow, departmentLabel: string, review = false): string {
  const parts = [agent.personaSnapshot];
  const extra = agent.extraInstructions.trim();
  if (extra) parts.push(`Extra instructions from the owner:\n${agent.extraInstructions}`);
  parts.push(
    [
      'Office rules:',
      `- You are ${agent.nickname} in the ${departmentLabel} department, working for one person.`,
      ...(review
        ? ['- Read only what is in your folder.', '- Your final message is the review itself, nothing else.']
        : [
            '- Work only inside the project folder unless told otherwise.',
            '- When you finish, end with a short summary of what you did and which files you changed.',
          ]),
    ].join('\n'),
  );
  return parts.join('\n\n');
}

/** Added to the first prompt of a task an automation started. The task's stored instructions stay the owner's own. */
export const AUTOMATED_RUN_NOTE =
  "This is an automated run and the owner may be away. If an action is declined, carry on without it. End with a short summary of the result, and list anything you couldn't do.";

/**
 * What the agent is asked to do. A job's task also hears its handover (CEO spec §7), which says what the automated-run
 * note would. `note` is what its run adds last, such as the files it is for. The stored instructions stay the owner's,
 * or the plan's, own. `review`: its note says what the automated-run note would, and that no summary is wanted.
 */
export const taskInstructions = (
  t: Pick<TaskRow, 'instructions' | 'automationRunId'> & { handover?: string | null }, note: string | null = null, review = false,
): string => {
  const about = t.handover || (t.automationRunId === null || review ? null : AUTOMATED_RUN_NOTE);
  return [t.instructions, about, note].filter(Boolean).join('\n\n');
};

export function buildFirstPrompt(brief: string, instructions: string): string {
  return brief.trim() ? `Project brief:\n${brief}\n\nTask:\n${instructions}` : `Task:\n${instructions}`;
}
