import fs from 'node:fs';
import { AbortError } from '../errors.js';
import type { AgentEngine, EngineMessage, EngineRunParams } from './engine.js';

export type FakeStep =
  | { say: string }
  | { tool: string; input: Record<string, unknown>; result?: string }
  | { result: { subtype?: string; costUsd: number } }
  | { waitForAbort: true }
  | { throw: string };
export interface FakeScript {
  match?: string;
  steps: FakeStep[];
}

function waitForAbort(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal.aborted) return reject(new AbortError('aborted'));
    const onAbort = () => {
      signal.removeEventListener('abort', onAbort);
      reject(new AbortError('aborted'));
    };
    signal.addEventListener('abort', onAbort);
  });
}

export class FakeEngine implements AgentEngine {
  calls: EngineRunParams[] = [];
  private readonly matched: FakeScript[] = [];
  private readonly queue: FakeStep[][] = [];
  private sessions = 0;
  private toolIds = 0;

  constructor(scripts: Array<FakeStep[] | FakeScript>) {
    for (const s of scripts) {
      if (Array.isArray(s)) this.queue.push(s);
      else if (s.match !== undefined) this.matched.push(s);
      else this.queue.push(s.steps);
    }
  }

  static fromFile(path: string): FakeEngine {
    const data: unknown = JSON.parse(fs.readFileSync(path, 'utf8'));
    if (!Array.isArray(data)) throw new Error(`FakeEngine.fromFile: ${path} must contain a JSON array of scripts`);
    return new FakeEngine(data as FakeScript[]);
  }

  private pick(prompt: string): FakeStep[] {
    const hit = this.matched.find((s) => prompt.includes(s.match as string));
    if (hit) return hit.steps;
    const next = this.queue.shift();
    if (!next) throw new Error('FakeEngine: no script for prompt');
    return next;
  }

  async *run(p: EngineRunParams): AsyncIterable<EngineMessage> {
    this.calls.push(p);
    const steps = this.pick(p.prompt);
    const signal = p.abortSignal;
    yield { kind: 'session', sessionId: p.resumeSessionId ?? `fake-session-${++this.sessions}` };
    for (const step of steps) {
      if (signal.aborted) throw new AbortError('aborted');
      if ('say' in step) {
        yield { kind: 'text', text: step.say };
      } else if ('tool' in step) {
        const o = { signal };
        let decision = await p.permissions.preToolUse(step.tool, step.input, o);
        if (decision?.behavior !== 'deny') decision = await p.permissions.canUseTool(step.tool, step.input, o);
        const id = `fake-tool-${++this.toolIds}`;
        yield { kind: 'tool_use', id, toolName: step.tool, input: step.input };
        yield decision.behavior === 'deny'
          ? { kind: 'tool_result', toolUseId: id, isError: true, content: decision.message }
          : { kind: 'tool_result', toolUseId: id, isError: false, content: step.result ?? 'ok' };
      } else if ('waitForAbort' in step) {
        await waitForAbort(signal);
      } else if ('throw' in step) {
        throw new Error(step.throw);
      } else {
        yield { kind: 'result', subtype: step.result.subtype ?? 'success', costUsd: step.result.costUsd, numTurns: 1, durationMs: 1 };
      }
    }
  }
}
