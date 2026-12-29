import { BUDGET_MAX_USD, BUDGET_MIN_USD, JOB_STEPS_MAX, PROVIDER_LABELS, type JobPlan, type JobStep, type Provider } from '@agent-office/shared';

/** One hired agent as the CEO sees it. `role`: the roster's one-line description. */
export interface TeamLine { id: number; nickname: string; department: string; role: string; provider: Provider }

export type PlanAnswer = { kind: 'plan'; plan: JobPlan } | { kind: 'question'; text: string } | { kind: 'error'; error: string };

/** The CEO's built-in persona: it plans and never does the work (CEO spec §4). */
export const CEO_PERSONA = [
  "You are the CEO of a small AI office. The owner gives you jobs, and you plan who on the team does what.",
  'You read the project to understand the work, then split it into clear steps for the right agents, one after another.',
  "You never do the work yourself: you can't change files, run commands or go online.",
  'Your plans are short and practical, and every step says exactly what its agent should do and what to hand on.',
].join(' ');

const NO_ANSWER = 'End your final message with one json block: either a plan or a question, as described.';
const money = (n: number) => `$${n.toFixed(2).replace(/\.00$/, '')}`;
const RANGE = `${money(BUDGET_MIN_USD)} to ${money(BUDGET_MAX_USD)}`;

/**
 * The objects in the message's fenced blocks tagged json or nothing, last first, and why the last block that isn't
 * json couldn't be read. A block closes at a fence on its own line, so backticks inside a string don't end it.
 */
function blocks(message: string): { found: Record<string, unknown>[]; unreadable: string | null } {
  const found: Record<string, unknown>[] = [];
  let unreadable: string | null = null;
  for (const m of message.matchAll(/```[ \t]*([A-Za-z0-9_-]*)[^\n]*\n([\s\S]*?)\n[ \t]*```/g)) {
    if (!['', 'json'].includes(m[1]!.toLowerCase())) continue;
    try {
      const v: unknown = JSON.parse(m[2]!);
      if (v !== null && typeof v === 'object' && !Array.isArray(v)) found.push(v as Record<string, unknown>);
    } catch (err) {
      // not json: an earlier block may be
      unreadable = err instanceof Error ? err.message : String(err);
    }
  }
  return { found: found.reverse(), unreadable };
}

function agentOf(agent: unknown, n: number, team: { id: number; nickname: string }[]): number | string {
  const unknown = (name: string) => `Step ${n} names "${name}", who isn't on the team. Use a number from the team list.`;
  if (typeof agent === 'number') return team.some((t) => t.id === agent) ? agent : unknown(String(agent));
  if (typeof agent !== 'string' || !agent.trim()) return `Step ${n} has no agent.`;
  const name = agent.trim();
  if (/^\d+$/.test(name)) return agentOf(Number(name), n, team);
  const matches = team.filter((t) => t.nickname.trim().toLowerCase() === name.toLowerCase());
  if (matches.length > 1) return `Step ${n} names "${name}", and more than one agent has that nickname. Use the number instead.`;
  return matches[0]?.id ?? unknown(name);
}

/** Reads the CEO's answer: the last json block, checked against the team (CEO spec §5.2). Pure. */
export function parsePlan(message: string | null, team: { id: number; nickname: string }[]): PlanAnswer {
  const read = message === null ? { found: [], unreadable: null } : blocks(message);
  const obj = read.found[0];
  if (!obj) return { kind: 'error', error: read.unreadable !== null ? `Your json block couldn't be read: ${read.unreadable}` : NO_ANSWER };
  if (!('steps' in obj)) {
    const q = typeof obj.question === 'string' ? obj.question.trim() : '';
    return q ? { kind: 'question', text: q } : { kind: 'error', error: NO_ANSWER };
  }
  const raw = obj.steps;
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > JOB_STEPS_MAX) return { kind: 'error', error: `A plan has 1 to ${JOB_STEPS_MAX} steps.` };
  const steps: JobStep[] = [];
  for (const [i, s] of raw.entries()) {
    const n = i + 1;
    const r = (s ?? {}) as Record<string, unknown>;
    const agentId = agentOf(r.agent, n, team);
    if (typeof agentId === 'string') return { kind: 'error', error: agentId };
    if (typeof r.instructions !== 'string' || !r.instructions.trim()) return { kind: 'error', error: `Step ${n} has no instructions.` };
    const budget = r.budgetUsd;
    if (typeof budget !== 'number' || !(budget >= BUDGET_MIN_USD && budget <= BUDGET_MAX_USD)) {
      return { kind: 'error', error: `Step ${n}'s budget must be a number from ${RANGE}.` };
    }
    steps.push({ agentId, instructions: r.instructions.trim(), budgetUsd: budget, checkAfter: r.checkAfter === true && n < raw.length });
  }
  const missing = Array.isArray(obj.missing) ? obj.missing.filter((m): m is string => typeof m === 'string' && m.trim() !== '').map((m) => m.trim()) : [];
  return { kind: 'plan', plan: { summary: typeof obj.summary === 'string' ? obj.summary.trim() : '', steps, missing } };
}

/** What the CEO's planning task hears besides the job (CEO spec §5.1): the team, the rules and the answer format. */
export function buildCeoBriefing(team: TeamLine[], defaultBudgetUsd: number): string {
  const lines = team.length
    ? team.map((t) => `- ${t.id} · ${t.nickname} · ${t.department} · ${t.role} · ${PROVIDER_LABELS[t.provider]}${t.provider === 'claude' ? '' : ", can't go online"}`)
    : ['Nobody is on the team yet. Name the roles the job needs in "missing", and plan nothing until the owner hires them.'];
  return [
    'Your team (only these agents can do steps; use their numbers):',
    lines.join('\n'),
    [
      'How to plan:',
      '- Read the project folder to understand the work.',
      `- Split the job into 1 to ${JOB_STEPS_MAX} steps. They run one after another in this project folder.`,
      "- Each agent sees only the project folder, its own instructions and the earlier steps' final messages, so write instructions that stand on their own.",
      `- Give each step a budget from ${RANGE}. ${money(defaultBudgetUsd)} is the usual choice. Only Claude agents are held to it.`,
      '- Set "checkAfter" to true on a step whose work the owner should look at before the next step starts.',
      '- If the job needs a role nobody on the team has, name it in "missing" and plan with the agents there are.',
      "- If the job isn't clear enough to plan, ask the owner one question instead.",
    ].join('\n'),
    [
      'End your final message with one json block. Either a plan:',
      '```json',
      '{ "summary": "One sentence on the plan.", "steps": [{ "agent": 4, "instructions": "What this agent does and hands on.", "budgetUsd": 5, "checkAfter": false }], "missing": [] }',
      '```',
      'or a question:',
      '```json',
      '{ "question": "Your one question for the owner." }',
      '```',
    ].join('\n'),
  ].join('\n\n');
}
