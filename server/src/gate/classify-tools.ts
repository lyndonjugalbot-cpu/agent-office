import { isInside, resolvePath } from './paths.js';
import type { Classification, GateContext, ToolCall } from './types.js';

const ask11 = (toolName: string, reason: string): Classification => ({
  decision: 'ask',
  rule: 11,
  reason,
  summary: `Use the ${toolName} tool`,
});

/** Static prefix of a glob pattern: everything before the first `*`, `?`, `[` or `{`. */
function staticPrefix(pattern: string): string {
  const i = pattern.search(/[*?[{]/);
  return i === -1 ? pattern : pattern.slice(0, i);
}

/** Classify every tool except Bash (spec §8.1 rules 1-4 and 11). */
export function classifyTool(call: ToolCall, ctx: GateContext): Classification {
  const { toolName, input } = call;
  const n = ctx.toolNames;

  if (toolName === n.webSearch || toolName === n.webFetch) {
    return { decision: 'allow', rule: 4, reason: 'Web tools do not touch local files.', summary: `Use the ${toolName} tool` };
  }

  let raws: string[];
  if (toolName === n.read || toolName === n.write || toolName === n.edit || toolName === n.notebookEdit) {
    const field = toolName === n.notebookEdit ? 'notebook_path' : 'file_path';
    const v = input[field];
    if (typeof v !== 'string' || v === '') return ask11(toolName, `Missing or invalid ${field}.`);
    raws = [v];
  } else if (toolName === n.glob || toolName === n.grep) {
    const v = input.path;
    if (v !== undefined && typeof v !== 'string') return ask11(toolName, 'Invalid path.');
    raws = [v === undefined || v === '' ? ctx.cwd : v];
    if (toolName === n.glob && typeof input.pattern === 'string' && /^[/~]/.test(input.pattern)) {
      raws.push(staticPrefix(input.pattern));
    }
  } else {
    return ask11(toolName, 'No rule covers this tool, so the owner decides.');
  }

  const resolved = raws.map((r) => resolvePath(r, ctx));

  const blocked = resolved.find((p) => ctx.blockedRoots.some((b) => isInside(p, b)));
  if (blocked !== undefined) {
    return {
      decision: 'block',
      rule: 1,
      reason: "Agents can't access the app's own data or your Claude settings.",
      summary: `Blocked: access to a protected folder: ${blocked}`,
    };
  }

  const outside = resolved.find((p) => !isInside(p, ctx.projectRoot));
  if (outside !== undefined) {
    return {
      decision: 'ask',
      rule: 3,
      reason: 'A path resolves outside the project folder.',
      summary: `Read or change a file outside the project: ${outside}`,
    };
  }

  return { decision: 'allow', rule: 2, reason: 'Every path is inside the project folder.', summary: `Use the ${toolName} tool inside the project` };
}
