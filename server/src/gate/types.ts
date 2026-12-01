import fs from 'node:fs';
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

function realIfExists(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
}

export function makeGateContext(a: {
  projectFolder: string;
  home: string;
  blockedRoots: string[];
  findings: SpikeFindings;
}): GateContext {
  const projectRoot = fs.realpathSync(a.projectFolder);
  return {
    projectRoot,
    cwd: projectRoot,
    home: a.home,
    blockedRoots: a.blockedRoots.map(realIfExists),
    bashDefault: a.findings.sandboxEnforcesWrites ? 'allow' : 'ask',
    toolNames: a.findings.toolNames,
  };
}
