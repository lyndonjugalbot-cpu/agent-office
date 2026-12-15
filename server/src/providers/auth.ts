/**
 * Launches a provider's own subscription sign-in or sign-out CLI from Settings.
 * Never passes API keys; only runnable providers (Claude, ChatGPT) can sign in.
 */
import { spawn } from 'node:child_process';
import { PROVIDER_LABELS, RUNNABLE_PROVIDERS, type Provider } from '@agent-office/shared';
import { authCommand } from '../claude/auth-cli.js';
import { ConflictError, ProviderAuthError, ValidationError } from '../errors.js';
import { redactSecrets } from '../redact.js';
import { cleanEnv } from './status.js';

export type ProviderAuthAction = 'login' | 'logout';

export interface ProviderAuth {
  run(provider: Provider, action: ProviderAuthAction): Promise<void>;
}

const LOGIN_TIMEOUT_MS = 5 * 60_000;
const LOGOUT_TIMEOUT_MS = 30_000;

/** Builds the exact CLI command to sign in or out of a provider, without API-key env vars. */
export function providerAuthCommand(
  provider: Provider,
  action: ProviderAuthAction,
  o: { claudeConfigDir: string; claudeBin: string | null; codexBin: string | null },
): { file: string; args: string[]; env: NodeJS.ProcessEnv } {
  if (!RUNNABLE_PROVIDERS.includes(provider)) {
    throw new ValidationError(`${PROVIDER_LABELS[provider]} sign-in is not available yet (coming soon).`);
  }
  if (provider === 'claude') {
    try {
      const cmd = authCommand(action, { claudeConfigDir: o.claudeConfigDir, binary: o.claudeBin });
      return { file: cmd.file, args: cmd.args, env: cmd.env as NodeJS.ProcessEnv };
    } catch (e) {
      throw new ValidationError((e as Error).message);
    }
  }
  if (!o.codexBin) {
    throw new ValidationError('Codex CLI is not installed on this Mac. Install it to sign in with ChatGPT.');
  }
  return { file: o.codexBin, args: [action], env: cleanEnv() };
}

function lastErrorLine(output: string): string | null {
  const lines = output
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return lines.length > 0 ? lines[lines.length - 1] : null;
}

/** Runs provider auth commands via child_process.spawn, preventing concurrent runs per provider. */
export class ProviderAuthRunner implements ProviderAuth {
  private readonly active = new Set<Provider>();

  constructor(
    private readonly o: {
      claudeConfigDir: string;
      claudeBin: () => string | null;
      codexBin: () => string | null;
      loginTimeoutMs?: number;
      logoutTimeoutMs?: number;
    },
  ) {}

  async run(provider: Provider, action: ProviderAuthAction): Promise<void> {
    if (this.active.has(provider)) {
      throw new ConflictError(`${PROVIDER_LABELS[provider]} sign-in is already in progress.`);
    }
    const cmd = providerAuthCommand(provider, action, {
      claudeConfigDir: this.o.claudeConfigDir,
      claudeBin: this.o.claudeBin(),
      codexBin: this.o.codexBin(),
    });
    const timeoutMs = action === 'login' ? (this.o.loginTimeoutMs ?? LOGIN_TIMEOUT_MS) : (this.o.logoutTimeoutMs ?? LOGOUT_TIMEOUT_MS);
    this.active.add(provider);
    try {
      await new Promise<void>((resolve, reject) => {
        const child = spawn(cmd.file, cmd.args, { env: cmd.env, stdio: ['ignore', 'pipe', 'pipe'] });
        let output = '';
        const append = (chunk: Buffer): void => {
          output += chunk.toString('utf8');
          if (output.length > 16_384) output = output.slice(-16_384);
        };
        child.stdout?.on('data', append);
        child.stderr?.on('data', append);

        let timedOut = false;
        const timer = setTimeout(() => {
          timedOut = true;
          child.kill('SIGKILL');
        }, timeoutMs);

        child.on('error', (err) => {
          clearTimeout(timer);
          reject(new ProviderAuthError(`Could not start ${PROVIDER_LABELS[provider]} ${action}: ${redactSecrets(err.message)}`));
        });
        child.on('close', (code) => {
          clearTimeout(timer);
          if (timedOut) {
            reject(new ProviderAuthError(`${PROVIDER_LABELS[provider]} ${action} timed out.`));
            return;
          }
          if (code === 0) {
            resolve();
            return;
          }
          const detail = lastErrorLine(output);
          const safe = detail ? redactSecrets(detail) : null;
          reject(new ProviderAuthError(safe ? `${PROVIDER_LABELS[provider]} ${action} failed: ${safe}` : `${PROVIDER_LABELS[provider]} ${action} failed (exit ${code ?? 'unknown'}).`));
        });
      });
    } finally {
      this.active.delete(provider);
    }
  }
}

/** Stand-in for tests and e2e: never starts a real CLI or touches real credentials. */
export function fakeProviderAuthRunner(onAction?: (provider: Provider, action: ProviderAuthAction) => void | Promise<void>): ProviderAuth {
  return {
    async run(provider, action) {
      if (!RUNNABLE_PROVIDERS.includes(provider)) {
        throw new ValidationError(`${PROVIDER_LABELS[provider]} sign-in is not available yet (coming soon).`);
      }
      await onAction?.(provider, action);
    },
  };
}
