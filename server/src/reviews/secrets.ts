/** Keys with a form of their own. Every length is bounded: the text can be long, and comes from an agent. */
const KEYS = [
  /\bgh[pousr]_[A-Za-z0-9]{36}/, /\bgithub_pat_[A-Za-z0-9_]{22}/, /\bglpat-[A-Za-z0-9_-]{20}/, /\bnpm_[A-Za-z0-9]{36}/,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/, /\bAIza[A-Za-z0-9_-]{35}/, /\bxox[abeoprs]-[A-Za-z0-9-]{10}/, /\b[rs]k_(?:live|test)_[A-Za-z0-9]{16}/,
  /-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----/, /\beyJ[A-Za-z0-9_-]{10,2000}\.[A-Za-z0-9_-]{10,2000}\.[A-Za-z0-9_-]{10}/,
];
/** OpenAI's and Anthropic's. Words joined by dashes can look the same, but have no digit. */
const SK = /\bsk-[A-Za-z0-9_-]{20,300}/g;
/** scheme://user:password@host */
const IN_ADDRESS = /\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s:/@]{0,200}:([^\s/@]{1,200})@/gi;

const NAME = '(?:passw(?:or)?d|pwd|passphrase|secret|token|api[_-]?key|access[_-]?key|private[_-]?key)';
/** password = "…", "api_key": "…" */
const QUOTED = new RegExp(`${NAME}[\\w-]{0,40}["'\`]?\\s{0,5}(?:={1,3}|:)\\s{0,5}["'\`]([^\\s"'\`]{8,300})["'\`]`, 'gi');
/** API_KEY=… as in an env file. What goes on with a dot or a bracket is code. */
const IN_ENV = /\b[A-Z0-9_]{0,60}(?:PASSWORD|PASSWD|SECRET|TOKEN|KEY)[A-Z0-9_]{0,60}\s{0,5}=\s{0,5}([A-Za-z0-9+/_=-]{12,300})(?![\w.([+/=-])/g;

const PLACEHOLDER = /example|placeholder|your|change|dummy|fake|sample|test|todo|xxx|\*\*\*|[<>{}$]|^(?:password|passwd|pass|pwd|secret|token|postgres|root|admin|user)$/i;
const DOTTED_WORDS = /^[a-z_]+(?:\.\w+)+$/i;
const mixed = (s: string): boolean => /\d/.test(s) && /[a-z]/i.test(s);
const real = (s: string): boolean => !PLACEHOLDER.test(s) && !DOTTED_WORDS.test(s);

/**
 * Whether the text seems to hold a password or key (GitHub trigger spec §9). The owner reads every review before it is
 * posted; this catches what is easy to miss in a long one. Code that only names a password is fine.
 */
export function looksSecret(text: string): boolean {
  const some = (re: RegExp, ok: (value: string) => boolean): boolean => [...text.matchAll(re)].some((m) => ok(m[1] ?? m[0]));
  return KEYS.some((re) => re.test(text)) || some(SK, mixed) || some(IN_ADDRESS, real)
    || some(QUOTED, (v) => mixed(v) && real(v)) || some(IN_ENV, (v) => mixed(v) && real(v));
}
