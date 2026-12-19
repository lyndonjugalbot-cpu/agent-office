import type { ClaudeView } from '@agent-office/shared';

export type Segment = string | { code: string };

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export interface ClaudeStatusView {
  line: Segment[];
  command: string | null;
  /** Why the queue is held although the sign-in looks good (R22), or null. */
  held: string | null;
}

/**
 * The sign-in line for Settings, as text and `code` segments, the command to run when signed out, and the line that
 * says a refusal holds the queue.
 */
export function claudeStatusView(s: ClaudeView): ClaudeStatusView {
  const held = s.held === null ? null : `Claude refused the last task. ${s.held} New tasks wait until you press Check again.`;
  return { ...signInLine(s), held };
}

function signInLine(s: ClaudeView): { line: Segment[]; command: string | null } {
  // M6: the first check has not finished yet.
  if (s.checkedAt === null) return { line: ['Checking the Claude sign-in…'], command: null };
  switch (s.state) {
    case 'signed_in': {
      const who = s.email ? ` as ${s.email}` : '';
      const plan = s.plan ? ` · ${cap(s.plan)} plan` : '';
      return { line: [`Signed in${who}${plan}`], command: null };
    }
    case 'signed_out':
      return { line: ['Not signed in'], command: 'pnpm claude-login' };
    case 'wrong_method':
      return {
        line: [
          'This sign-in bills the API. Sign out, then sign in with your Claude subscription: ',
          { code: 'pnpm claude-logout' },
          ', then ',
          { code: 'pnpm claude-login' },
          '.',
        ],
        command: null,
      };
    case 'unavailable':
      return { line: ["Couldn't check the Claude sign-in"], command: null };
  }
}
