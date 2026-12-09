import type { ClaudeStatus } from '@agent-office/shared';

export type Segment = string | { code: string };

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** The sign-in line for Settings, as text and `code` segments, and the command to run when signed out. */
export function claudeStatusView(s: ClaudeStatus): { line: Segment[]; command: string | null } {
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
