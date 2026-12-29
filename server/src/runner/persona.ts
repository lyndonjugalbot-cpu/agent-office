import type { AgentRow, TaskRow } from '../store/types.js';

export function buildPersonaBlock(agent: AgentRow, departmentLabel: string): string {
  const parts = [agent.personaSnapshot];
  const extra = agent.extraInstructions.trim();
  if (extra) parts.push(`Extra instructions from the owner:\n${agent.extraInstructions}`);
  parts.push(
    [
      'Office rules:',
      `- You are ${agent.nickname} in the ${departmentLabel} department, working for one person.`,
      '- Work only inside the project folder unless told otherwise.',
      '- When you finish, end with a short summary of what you did and which files you changed.',
    ].join('\n'),
  );
  return parts.join('\n\n');
}

/** Added to the first prompt of a task an automation started. The task's stored instructions stay the owner's own. */
export const AUTOMATED_RUN_NOTE =
  "This is an automated run and the owner may be away. If an action is declined, carry on without it. End with a short summary of the result, and list anything you couldn't do.";

/**
 * What the agent is asked to do. A job's task also hears its handover (CEO spec §7), which says what the automated-run
 * note would. The stored instructions stay the owner's, or the plan's, own.
 */
export const taskInstructions = (t: Pick<TaskRow, 'instructions' | 'automationRunId'> & { handover?: string | null }): string => {
  if (t.handover) return `${t.instructions}\n\n${t.handover}`;
  return t.automationRunId === null ? t.instructions : `${t.instructions}\n\n${AUTOMATED_RUN_NOTE}`;
};

export function buildFirstPrompt(brief: string, instructions: string): string {
  return brief.trim() ? `Project brief:\n${brief}\n\nTask:\n${instructions}` : `Task:\n${instructions}`;
}
