import path from 'node:path';
import { resolvePath, UNRESOLVABLE } from './paths.js';
import type { SpikeFindings, ToolNames } from './findings.js';

export type Decision = 'allow' | 'ask' | 'block';

export interface ToolCall {
  toolName: string;
  input: Record<string, unknown>;
}

/** Narrow read-only scope for the active Claude session's saved oversized tool outputs (F5). */
export interface ToolResultsScope {
  projectsDir: string;
  sessionId: () => string | null;
}

export interface GateContext {
  projectRoot: string;
  cwd: string;
  home: string;
  blockedRoots: string[];
  toolResults?: ToolResultsScope;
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
  claudeConfigDir?: string;
  sessionId?: () => string | null;
}): GateContext {
  const at = { cwd: process.cwd(), home: a.home };
  const projectRoot = resolvePath(a.projectFolder, at);
  if (projectRoot === UNRESOLVABLE) throw new Error(`Cannot resolve the project folder: ${a.projectFolder}`);
  // A blocked root that resolved to the sentinel could never match (isInside is false for it), so refuse it.
  const blockedRoots = a.blockedRoots.map((r) => {
    const b = resolvePath(r, at);
    if (b === UNRESOLVABLE) throw new Error(`Cannot resolve a blocked folder: ${r}`);
    return b;
  });
  let toolResults: ToolResultsScope | undefined;
  if (a.claudeConfigDir && a.sessionId) {
    const projectsDir = resolvePath(path.join(a.claudeConfigDir, 'projects'), at);
    if (projectsDir === UNRESOLVABLE) throw new Error(`Cannot resolve the Claude projects folder: ${a.claudeConfigDir}`);
    toolResults = { projectsDir, sessionId: a.sessionId };
  }
  return {
    projectRoot,
    cwd: projectRoot,
    home: a.home,
    blockedRoots,
    ...(toolResults ? { toolResults } : {}),
    bashDefault: a.findings.sandboxEnforcesWrites ? 'allow' : 'ask',
    toolNames: a.findings.toolNames,
  };
}
