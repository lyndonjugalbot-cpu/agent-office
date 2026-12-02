import { rmSync } from 'node:fs';

/** Removes the temporary home, roster repo and project folder made by prepareE2eEnv. */
export default function globalTeardown(): void {
  const root = process.env.AGENT_OFFICE_E2E_ROOT;
  if (root?.includes('agent-office-e2e-')) rmSync(root, { recursive: true, force: true });
}
