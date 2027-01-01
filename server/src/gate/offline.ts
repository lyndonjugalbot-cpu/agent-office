import type { SandboxSettings } from '@anthropic-ai/claude-agent-sdk';
import type { SpikeFindings } from './findings.js';

/**
 * Runs that files start may not go online (file triggers spec §8.1): their text can come from anyone, and nobody is
 * there to notice. The web tools are gone, and commands stay only where the sandbox is proven to keep them offline.
 */
export const OFFLINE_MESSAGE = 'This run has no internet access, so this action was blocked.';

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
