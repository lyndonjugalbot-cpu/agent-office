import { classifyBash } from './bash.js';
import { classifyTool } from './classify-tools.js';
import type { Classification, GateContext, ToolCall } from './types.js';

/** Route an agent tool call to the right classifier (spec §8.1). */
export function classify(call: ToolCall, ctx: GateContext): Classification {
  if (call.toolName === ctx.toolNames.bash) {
    const command = call.input.command;
    if (typeof command !== 'string' || command.trim() === '') {
      return { decision: 'ask', rule: 11, reason: 'Missing or invalid command.', summary: `Use the ${call.toolName} tool` };
    }
    return classifyBash(command, ctx);
  }
  return classifyTool(call, ctx);
}
