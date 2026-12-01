/**
 * Results of the Agent SDK verification spike (spec §8.4).
 * Conservative defaults until the owner runs `pnpm spike` and records the real findings.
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
  verified: false,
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
  preToolUseCanWait: false,
  preToolUseTimeoutS: 60,
  sandboxEnforcesWrites: false,
  sandboxOption: null,
};
