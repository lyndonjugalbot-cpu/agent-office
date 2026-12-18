/**
 * Fetches the default agency-agents roster at desktop packaging/CI time into git-ignored
 * `desktop/resources/roster/` so laptops without `git` or internet still get the roster on first launch.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'resources', 'roster');
const URL = process.env.AGENT_OFFICE_ROSTER_URL ?? 'https://github.com/msitarzewski/agency-agents';

if (existsSync(OUT)) rmSync(OUT, { recursive: true, force: true });
mkdirSync(dirname(OUT), { recursive: true });

execFileSync('git', ['clone', '--depth', '1', URL, OUT], { stdio: 'inherit' });
// Strip .git so the snapshot is clean static data inside extraResources.
rmSync(join(OUT, '.git'), { recursive: true, force: true });
console.log(`Bundled offline roster snapshot into ${OUT}`);
