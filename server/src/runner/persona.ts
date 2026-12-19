import type { AgentRow } from '../store/types.js';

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

export function buildFirstPrompt(brief: string, instructions: string): string {
  return brief.trim() ? `Project brief:\n${brief}\n\nTask:\n${instructions}` : `Task:\n${instructions}`;
}
