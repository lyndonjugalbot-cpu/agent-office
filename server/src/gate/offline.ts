import type { SandboxSettings } from '@anthropic-ai/claude-agent-sdk';
import path from 'node:path';
import type { Store, TaskRow } from '../store/types.js';
import type { SpikeFindings } from './findings.js';
import { isInside, resolvePaths } from './paths.js';
import type { GateContext, ToolCall } from './types.js';

/**
 * Runs that files start may not go online (file triggers spec §8.1): their text can come from anyone, and nobody is
 * there to notice. The web tools are gone, and commands stay only where the sandbox is proven to keep them offline.
 */
export const OFFLINE_MESSAGE = 'This run has no internet access, so this action was blocked.';

export const OFFLINE_GIT_MESSAGE = "This run can't change git's own files, so this action was blocked.";

/** Whether the task's run was started without internet access. It is read from the run, so it stays as the run began. */
export const isOffline = (store: Pick<Store, 'automationRuns'>, t: Pick<TaskRow, 'automationRunId'>): boolean =>
  t.automationRunId !== null && store.automationRuns.get(t.automationRunId)?.internet === false;

/** Whether an offline run keeps its commands on this kind of computer. */
export const keepsCommands = (f: SpikeFindings, platform: string = process.platform): boolean =>
  f.sandboxEnforcesWrites && f.offlineCommandPlatforms.includes(platform);

/** Every tool an offline run has. Anything else is refused, whatever its name. */
export function offlineTools(f: SpikeFindings, platform?: string): string[] {
  const t = f.toolNames;
  return [t.read, t.write, t.edit, t.notebookEdit, t.glob, t.grep, ...(keepsCommands(f, platform) ? [t.bash] : [])];
}

/** The sandbox's network for an offline run: no website is allowed, and one that isn't is refused without asking. */
export const OFFLINE_NETWORK: NonNullable<SandboxSettings['network']> = { allowedDomains: [], strictAllowlist: true };

/** A path that names another computer on Windows: \\server\share, //server/share, and the longer forms of both. */
const SERVER_PATH = /^[\s\p{Cc}]*(?:[\\/]{2}|[\\/]\?\?[\\/])/u;
const SERVER_IN_PATTERN = /(?:^|[{,])[\s\p{Cc}]*(?:[\\/]{2}|[\\/]\?\?[\\/])/u;
/** `.git`, and the other ways Windows lets it be written. */
const GIT_PART = /^(?:\.git[. ]*(?::.*)?|git~\d+)$/i;
const isGits = (p: string): boolean => p.split(/[\\/]/).some((part) => GIT_PART.test(part));

/**
 * Why an offline run may not use a file tool as asked, or null. Called before anything looks at the path:
 * - On Windows, only looking at a path on another computer contacts it, so the path itself could carry text out. A
 *   project kept on such a computer stays within reach.
 * - Git's own files can hold commands, which would run later and outside this run when something else uses git.
 */
export function offlineFileRefusal(call: ToolCall, ctx: GateContext, f: SpikeFindings, platform: string = process.platform): string | null {
  const { toolName, input } = call;
  const t = f.toolNames;
  const paths = [input.file_path, input.notebook_path, input.path].filter((p) => typeof p === 'string');
  if (platform === 'win32') {
    const elsewhere = (p: string): boolean => SERVER_PATH.test(p) && !isInside(path.win32.normalize(p), ctx.projectRoot, true);
    if (paths.some(elsewhere)) return OFFLINE_MESSAGE;
    if (toolName === t.glob && typeof input.pattern === 'string' && SERVER_IN_PATTERN.test(input.pattern)) return OFFLINE_MESSAGE;
  }
  if (![t.write, t.edit, t.notebookEdit].includes(toolName)) return null;
  return paths.some((p) => [p, ...resolvePaths(p, ctx)].some(isGits)) ? OFFLINE_GIT_MESSAGE : null;
}
