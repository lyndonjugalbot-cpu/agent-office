/**
 * Results of the Agent SDK verification spike (spec §8.4).
 * Spike run 2026-12-13 (conclusive, subscription-only, no extra usage): every
 * outside-folder tool call reached canUseTool, the Bash sandbox blocked the
 * outside write, a deny reached the agent, and a PreToolUse hook waited 90 s
 * under a 3600 s matcher timeout.
 * The owner unlocked the real engine on 2026-12-13 before every unlock condition
 * in docs/superpowers/spikes/2026-11-30-sdk-permissions.md held: `pnpm test:smoke`
 * still fails F5 (an oversized output can't be read back from the config folder),
 * and unlock condition 3 (stopped-run usage) is not yet decided.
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
};
