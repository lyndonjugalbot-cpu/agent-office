/**
 * Results of the Agent SDK verification spike (spec §8.4).
 * Spike run 2026-12-13 (conclusive, subscription-only, no extra usage): every
 * outside-folder tool call reached canUseTool, the Bash sandbox blocked the
 * outside write, a deny reached the agent, and a PreToolUse hook waited 90 s
 * under a 3600 s matcher timeout.
 * All unlock conditions in docs/superpowers/spikes/2026-11-30-sdk-permissions.md
 * passed `pnpm test:smoke` on 2026-12-19 (including F5 oversized output read-back).
 * Checked again on SDK 0.3.358 on 2026-12-30: the gate still asks before an outside write, and the sandbox stops it.
 * Offline runs checked on macOS on 2027-01-02 (SDK 0.3.358): all eight ways out were stopped, name lookups included.
 */
export interface ToolNames {
  read: string;
  write: string;
  edit: string;
  notebookEdit: string;
  glob: string;
  grep: string;
  bash: string;
  webSearch: string;
  webFetch: string;
  subagent: string;
}

export interface SpikeFindings {
  /** false until the owner has run the spike */
  verified: boolean;
  /** from the SDK init message's tool list */
  toolNames: ToolNames;
  /** tools whose outside-folder calls never reached canUseTool */
  toolsBypassingCanUseTool: string[];
  /** a PreToolUse hook could wait 90 s without timing out */
  preToolUseCanWait: boolean;
  /** the hook matcher timeout (seconds) that achieved that */
  preToolUseTimeoutS: number;
  /** Bash couldn't write outside cwd with `sandbox` set */
  sandboxEnforcesWrites: boolean;
  /** exact `sandbox` value used */
  sandboxOption: Record<string, unknown> | null;
  /** Platforms where a real run showed that the sandbox keeps commands off every website (file triggers spec §8.1). */
  offlineCommandPlatforms: string[];
}

export const SPIKE_FINDINGS: SpikeFindings = {
  verified: true,
  toolNames: {
    read: 'Read',
    write: 'Write',
    edit: 'Edit',
    notebookEdit: 'NotebookEdit',
    glob: 'Glob',
    grep: 'Grep',
    bash: 'Bash',
    webSearch: 'WebSearch',
    webFetch: 'WebFetch',
    subagent: 'Agent',
  },
  toolsBypassingCanUseTool: [],
  preToolUseCanWait: true,
  preToolUseTimeoutS: 3600,
  sandboxEnforcesWrites: true,
  sandboxOption: {
    enabled: true,
    failIfUnavailable: true,
    autoAllowBashIfSandboxed: false,
    allowUnsandboxedCommands: false,
  },
  offlineCommandPlatforms: ['darwin'],
};
