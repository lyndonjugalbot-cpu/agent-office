/**
 * Pure output scrubbing for the SDK spike, so the report and the committed fixture never carry the
 * owner's temp paths, home folder, username or API key. No I/O: unit-tested directly.
 */
export interface SanitiseContext {
  /** the spike temp root, in every form the OS may print (realpath and as created) */
  roots: string[];
  /** OS temp dirs (`os.tmpdir()` and its realpath) */
  tmpDirs: string[];
  home: string;
  username: string;
}

const SUBDIRS = ['project', 'outside', 'claude-config'];
/** macOS per-user temp dirs: /var/folders/xx/yyyy/T, with or without the /private prefix */
const MAC_TMP = /(?:\/private)?\/var\/folders\/[^/\s"'\\]+\/[^/\s"'\\]+\/T(?![^/\s"'\\])/g;

/** `/private/var/...` is also printed as `/var/...` on macOS (and vice versa). */
function withAliases(p: string): string[] {
  if (p.startsWith('/private/var/')) return [p, p.slice('/private'.length)];
  if (p.startsWith('/var/')) return [p, `/private${p}`];
  return [p];
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function makeSanitiser(ctx: SanitiseContext): (s: string) => string {
  const pairs: [string, string][] = [];
  for (const root of ctx.roots.filter(Boolean).flatMap(withAliases)) {
    for (const sub of SUBDIRS) pairs.push([`${root}/${sub}`, `/tmp/${sub}`]);
    pairs.push([root, '/tmp/spike-root']);
  }
  for (const t of ctx.tmpDirs.filter(Boolean).flatMap(withAliases)) pairs.push([t, '/tmp']);
  pairs.sort((a, b) => b[0].length - a[0].length); // longest first, so /private/var wins over /var
  const user =
    ctx.username.length >= 3 ? new RegExp(`(?<![A-Za-z0-9_])${escapeRe(ctx.username)}(?![A-Za-z0-9_])`, 'gi') : null;

  return (s: string) => {
    for (const [from, to] of pairs) s = s.split(from).join(to);
    s = s.replace(MAC_TMP, '/tmp');
    if (ctx.home) s = s.split(ctx.home).join('/home/owner');
    if (user) s = s.replace(user, 'owner');
    return s;
  };
}

/** True if the text holds the key, or its last 12 characters (a masked or partial echo). */
export function leaksKey(text: string, key: string): boolean {
  if (!key) return false;
  return text.includes(key) || text.includes(key.slice(-12));
}
