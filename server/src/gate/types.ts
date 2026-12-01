import { resolvePath } from './paths.js';
import type { SpikeFindings, ToolNames } from './findings.js';

export type Decision = 'allow' | 'ask' | 'block';

export interface ToolCall {
  toolName: string;
  input: Record<string, unknown>;
}

export interface GateContext {
  projectRoot: string;
  cwd: string;
  home: string;
  blockedRoots: string[];
  bashDefault: 'allow' | 'ask';
  toolNames: ToolNames;
}

export interface Classification {
  decision: Decision;
  rule: number;
  reason: string;
  summary: string;
}

export function makeGateContext(a: {
  projectFolder: string;
  home: string;
  blockedRoots: string[];
  findings: SpikeFindings;
}): GateContext {
  const at = { cwd: process.cwd(), home: a.home };
  const projectRoot = resolvePath(a.projectFolder, at);
  return {
    projectRoot,
    cwd: projectRoot,
    home: a.home,
    blockedRoots: a.blockedRoots.map((r) => resolvePath(r, at)),
    bashDefault: a.findings.sandboxEnforcesWrites ? 'allow' : 'ask',
    toolNames: a.findings.toolNames,
  };
}
