import { chmodSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { codexMcpList, codexToolsOff, CODEX_TOOLS_ON_MESSAGE } from '../../src/providers/codex-offline.js';

/** Codex with these servers set up; `obeys` is whether turning one off works. */
function codex(names: string[], obeys = true) {
  const asked: string[][] = [];
  const list = async (settings: string[]): Promise<string> => {
    asked.push(settings);
    const off = settings.some((s) => s.startsWith('mcp_servers=')) && obeys;
    return JSON.stringify(names.map((name) => ({ name, enabled: !off })));
  };
  return { asked, list };
}

describe('codexToolsOff (file triggers spec §8.1)', () => {
  it('turns off connected apps, browsers and plugins, and needs nothing more without servers', async () => {
    const c = codex([]);
    const settings = await codexToolsOff(c.list, ['first=1']);
    expect(settings[0]).toBe('first=1');
    for (const f of ['apps', 'plugins', 'browser_use', 'computer_use']) expect(settings).toContain(`features.${f}=false`);
    expect(settings.some((s) => s.startsWith('mcp_servers'))).toBe(false);
    expect(c.asked).toEqual([settings]);
  });
  it('turns off every server by name, whatever the name, and checks that they are off', async () => {
    const c = codex(['mail', 'odd.name "x"']);
    const settings = await codexToolsOff(c.list, ['first=1']);
    expect(settings.at(-1)).toBe('mcp_servers={"mail" = {enabled = false}, "odd.name \\"x\\"" = {enabled = false}}');
    expect(c.asked).toHaveLength(2);
    expect(c.asked[1]).toEqual(settings);
  });
  it.each([
    ['a server stays on', codex(['mail'], false).list],
    ['Codex fails', async () => { throw new Error('boom'); }],
    ['the answer is not a list', async () => '{}'],
    ['the answer is not JSON', async () => 'No MCP servers'],
    ['a server has no name', async () => '[{"enabled":false}]'],
  ])('refuses when %s', async (_why, list) => {
    await expect(codexToolsOff(list, [])).rejects.toThrow(CODEX_TOOLS_ON_MESSAGE);
  });
});

it.skipIf(process.platform === 'win32')('codexMcpList asks in the project folder, with the settings and without API keys', async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ao-codex-')));
  const bin = join(dir, 'codex');
  writeFileSync(bin, '#!/bin/sh\nprintf "%s\\n" "$PWD" "key=$OPENAI_API_KEY" "$@"\n');
  chmodSync(bin, 0o755);
  process.env.OPENAI_API_KEY = 'x';
  try {
    expect((await codexMcpList(bin, dir)(['a=1', 'b=2'])).split('\n')).toEqual([dir, 'key=', 'mcp', 'list', '--json', '-c', 'a=1', '-c', 'b=2', '']);
  } finally {
    delete process.env.OPENAI_API_KEY;
  }
  await expect(codexMcpList(null, dir)([])).rejects.toThrow();
  await expect(codexMcpList(join(dir, 'none'), dir)([])).rejects.toThrow();
});
