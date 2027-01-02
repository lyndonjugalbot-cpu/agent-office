import type { GitHubStatus } from '@agent-office/shared';

/** The line that says how the GitHub sign-in is. */
export function githubText(s: GitHubStatus): string {
  switch (s.state) {
    case 'unknown': return 'Checking…';
    case 'signed_in': return `Signed in as ${s.login}`;
    case 'signed_out': return 'Not signed in';
    case 'signing_in': return s.code ? 'Open GitHub and type this code:' : 'Starting the sign-in…';
    case 'missing': return "GitHub's tool is missing. Install Agent Office again.";
    case 'unreachable': return "GitHub can't be reached right now.";
  }
}

export const canSignIn = (s: GitHubStatus): boolean => s.state === 'signed_out';
