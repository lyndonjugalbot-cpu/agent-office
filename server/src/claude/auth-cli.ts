import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { appPaths, ensureAppDirs } from '../config/paths.js';
import { agentEnv } from '../runner/claude-engine.js';
import { resolveClaudeBinary } from './binary.js';

export const MISSING_BINARY_MESSAGE = 'The Claude Code binary bundled with the Agent SDK is missing. Run pnpm install.';

/** What `pnpm claude-login` and `pnpm claude-logout` run: Claude Code's own sign-in, kept in the app's own Claude folder. */
export function authCommand(
  action: 'login' | 'logout',
  o: { claudeConfigDir: string; binary: string | null },
): { file: string; args: string[]; env: Record<string, string | undefined>; banner: string } {
  if (!o.binary) throw new Error(MISSING_BINARY_MESSAGE);
  return {
    file: o.binary,
    args: action === 'login' ? ['auth', 'login', '--claudeai'] : ['auth', 'logout'],
    env: agentEnv(o.claudeConfigDir),
    banner:
      action === 'login'
        ? `Signing in to Claude for Agent Office, in ${o.claudeConfigDir}. Your browser will finish the sign-in on Anthropic's page.`
        : `Signing out of Claude for Agent Office, in ${o.claudeConfigDir}.`,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const action = process.argv[2];
  if (action !== 'login' && action !== 'logout') {
    console.error('Usage: auth-cli.ts login|logout');
    process.exit(1);
  }
  try {
    const paths = appPaths();
    ensureAppDirs(paths);
    const cmd = authCommand(action, { claudeConfigDir: paths.claudeConfigDir, binary: resolveClaudeBinary() });
    console.log(cmd.banner);
    const child = spawn(cmd.file, cmd.args, { env: cmd.env as NodeJS.ProcessEnv, stdio: 'inherit' });
    child.on('error', (e) => {
      console.error(e.message);
      process.exit(1);
    });
    child.on('exit', (code) => process.exit(code ?? 1));
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
