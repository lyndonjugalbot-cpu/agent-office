/**
 * Pure output scrubbing for the SDK spike, so the report and the committed fixture never carry the
 * owner's temp paths, home folder, username, account email or any Anthropic key. No I/O: unit-tested directly.
 */
export interface SanitiseContext {
  /** the spike temp root, in every form the OS may print (realpath and as created) */
  roots: string[];
  /** OS temp dirs (`os.tmpdir()` and its realpath) */
  tmpDirs: string[];
  home: string;
  username: string;
  /** the app's data folder (`paths.root`), which AGENT_OFFICE_HOME may place outside the home folder */
  appRoot?: string;
  /** the signed-in account's email, from the sign-in check (M5) */
  email?: string | null;
}

/** What the account's email becomes in the output. */
export const EMAIL_PLACEHOLDER = 'you@example.com';

const SUBDIRS = ['project', 'outside'];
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
  if (ctx.appRoot) for (const a of withAliases(ctx.appRoot)) pairs.push([a, '/home/owner/.agent-office']);
  pairs.sort((a, b) => b[0].length - a[0].length); // longest first, so /private/var wins over /var
  const user =
    ctx.username.length >= 3 ? new RegExp(`(?<![A-Za-z0-9_])${escapeRe(ctx.username)}(?![A-Za-z0-9_])`, 'gi') : null;
  const email = ctx.email ? new RegExp(escapeRe(ctx.email), 'gi') : null;

  return (s: string) => {
    // The email first: the username may be part of it.
    if (email) s = s.replace(email, EMAIL_PLACEHOLDER);
    for (const [from, to] of pairs) s = s.split(from).join(to);
    s = s.replace(MAC_TMP, '/tmp');
    if (ctx.home) s = s.split(ctx.home).join('/home/owner');
    if (user) s = s.replace(user, 'owner');
    return s;
  };
}

/**
 * Reduces each `rate_limit_event`'s info to `{ status, rateLimitType }`: the rest describes the owner's account
 * (billing and extra-usage state, utilization, reset time) and must not reach the committed fixture.
 */
export function scrubRateLimits(messages: unknown[]): unknown[] {
  return messages.map((m) => {
    const e = m as { type?: string; rate_limit_info?: { status?: unknown; rateLimitType?: unknown } } | null;
    if (e?.type !== 'rate_limit_event') return m;
    const { status, rateLimitType } = e.rate_limit_info ?? {};
    return { ...e, rate_limit_info: { status, rateLimitType } };
  });
}

/** True if the text holds anything shaped like an Anthropic key (`sk-ant-`). */
export const leaksSecret = (text: string): boolean => /sk-ant-/.test(text);

/** True if the signed-in account's email (any letter case) is still in the text. The placeholder is not a leak. */
export function leaksEmail(text: string, email: string | null | undefined): boolean {
  if (!email || email.toLowerCase() === EMAIL_PLACEHOLDER) return false;
  return text.toLowerCase().includes(email.toLowerCase());
}
