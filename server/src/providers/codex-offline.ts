import { execFile } from 'node:child_process';
import { cleanEnv } from './status.js';

/**
 * Codex's sandbox keeps commands offline, but the tools the owner added to Codex (MCP servers, connected apps, browsers)
 * run outside it, and their settings apply to every run. A run that files start goes without them (file triggers spec §8.1).
 */
export const CODEX_TOOLS_ON_MESSAGE = "This run has no internet access, and ChatGPT's added tools couldn't be turned off, so it didn't start.";

/** Codex's own switches for tools that reach past its sandbox. A version that doesn't know one ignores it. */
const FEATURES = [
  'apps', 'plugins', 'remote_plugin', 'browser_use', 'browser_use_external', 'browser_use_full_cdp_access', 'in_app_browser', 'computer_use',
  'skill_mcp_dependency_install', 'tool_suggest', 'network_proxy',
];

/** Codex's MCP servers under these settings, as its `mcp list --json` prints them. */
export type McpList = (settings: string[]) => Promise<string>;

export const codexMcpList = (bin: string | null, cwd: string): McpList => (settings) =>
  new Promise((resolve, reject) => {
    if (!bin) return reject(new Error('Codex was not found.'));
    execFile(bin, ['mcp', 'list', '--json', ...settings.flatMap((s) => ['-c', s])], { cwd, env: cleanEnv(), timeout: 20_000, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024 },
      (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });

function servers(json: string): { name: string; on: boolean }[] {
  const all: unknown = JSON.parse(json);
  if (!Array.isArray(all)) throw new Error('not a list');
  return all.map((s: { name?: unknown; enabled?: unknown } | null) => {
    if (typeof s?.name !== 'string') throw new Error('a server without a name');
    return { name: s.name, on: s.enabled !== false };
  });
}

/**
 * `given`, and those that leave a run none of these tools. Throws unless Codex confirms that every server is off. It has
 * no such answer for its own switches.
 */
export async function codexToolsOff(list: McpList, given: string[]): Promise<string[]> {
  const settings = [...given, ...FEATURES.map((f) => `features.${f}=false`)];
  try {
    const found = servers(await list(settings));
    if (found.length === 0) return settings;
    // One table for all of them: a dotted key can't name a server that has a dot or a space in its name.
    settings.push(`mcp_servers={${found.map((s) => `${JSON.stringify(s.name)} = {enabled = false}`).join(', ')}}`);
    if (servers(await list(settings)).some((s) => s.on)) throw new Error('a server stayed on');
    return settings;
  } catch (e) {
    throw new Error(CODEX_TOOLS_ON_MESSAGE, { cause: e });
  }
}
