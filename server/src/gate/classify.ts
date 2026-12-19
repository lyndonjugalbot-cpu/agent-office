import { classifyBash, summarize } from './bash.js';
import { classifyTool } from './classify-tools.js';
import type { Classification, GateContext, ToolCall } from './types.js';

/** Route an agent tool call to the right classifier (spec §8.1). */
export function classify(call: ToolCall, ctx: GateContext): Classification {
  if (call.toolName === ctx.toolNames.bash) {
    const command = call.input.command;
    if (typeof command !== 'string' || command.trim() === '') {
      return { decision: 'ask', rule: 11, reason: 'Missing or invalid command.', summary: `Use the ${call.toolName} tool` };
    }
    const result = classifyBash(command, ctx);
    // The SDK's escape hatch from the sandbox: never allowed without the owner. Anything but false/absent counts.
    const unsandboxed = call.input.dangerouslyDisableSandbox !== undefined && call.input.dangerouslyDisableSandbox !== false;
    if (unsandboxed && result.decision === 'allow') {
      return {
        decision: 'ask',
        rule: 10,
        reason: 'The command asks to run outside the sandbox.',
        summary: `Run a command outside the sandbox: \`${summarize(command)}\``,
      };
    }
    return result;
  }
  return classifyTool(call, ctx);
}
