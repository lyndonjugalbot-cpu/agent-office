import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appPaths, blockedRoots } from '../../src/config/paths.js';
import { SPIKE_FINDINGS } from '../../src/gate/findings.js';
import { makeGateContext, type GateContext } from '../../src/gate/types.js';

/** A throwaway home folder with a project, an outside folder, a symlink out and the blocked roots (R31). */
export function makeGateFixture(): { base: string; home: string; realOutside: string; ctx: GateContext } {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-'));
  const home = path.join(base, 'home');
  fs.mkdirSync(path.join(home, 'proj', 'My Folder'), { recursive: true });
  fs.writeFileSync(path.join(home, 'proj', 'My Folder', 'Café.md'), 'x');
  fs.mkdirSync(path.join(home, 'outside'));
  fs.writeFileSync(path.join(home, 'outside', 'a.txt'), 'x');
  fs.symlinkSync('../outside', path.join(home, 'proj', 'link-out'));
  fs.mkdirSync(path.join(home, '.agent-office'));
  fs.writeFileSync(path.join(home, '.agent-office', 'config.json'), '{}');
  fs.mkdirSync(path.join(home, '.claude'));
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'), '{}');
  fs.writeFileSync(path.join(home, '.claude.json'), '{}');
  const realOutside = fs.realpathSync(path.join(home, 'outside'));
  const ctx = makeGateContext({
    projectFolder: path.join(home, 'proj'),
    home,
    blockedRoots: blockedRoots(appPaths(home), home),
    findings: SPIKE_FINDINGS,
  });
  return { base, home, realOutside, ctx };
}
