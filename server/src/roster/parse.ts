import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import matter from 'gray-matter';
import { FALLBACK_EMOJI, type Division, type RosterAgent } from '@agent-office/shared';

const refuse = (lang: string) => () => {
  throw new Error(`front matter engine "${lang}" is not allowed`);
};
// The roster is untrusted: executable front matter engines must never run.
const ENGINES = { js: refuse('js'), javascript: refuse('javascript'), coffee: refuse('coffee') };

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

function readDivisions(repoDir: string): Division[] {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(join(repoDir, 'divisions.json'), 'utf8'));
  } catch (e) {
    throw new Error(`Roster divisions.json is missing or unreadable: ${(e as Error).message}`);
  }
  const map = (raw as { divisions?: unknown } | null)?.divisions;
  if (!map || typeof map !== 'object' || Array.isArray(map)) {
    throw new Error('Roster divisions.json is malformed: "divisions" must be an object');
  }
  return Object.entries(map as Record<string, unknown>).map(([slug, v], order) => {
    const d = (v ?? {}) as { label?: unknown; color?: unknown };
    return { slug, label: str(d.label) ?? slug, color: str(d.color) ?? '#888888', order };
  });
}

function* walk(dir: string): Generator<string> {
  let names: string[];
  try {
    names = readdirSync(dir).sort();
  } catch {
    return;
  }
  for (const name of names) {
    if (name === '.git' || name === 'node_modules') continue;
    const p = join(dir, name);
    let st;
    try {
      st = lstatSync(p);
    } catch {
      continue;
    }
    if (st.isSymbolicLink()) continue; // the clone is untrusted
    if (st.isDirectory()) yield* walk(p);
    else if (st.isFile() && name.endsWith('.md')) yield p;
  }
}

type Parsed = Omit<RosterAgent, 'slug'> & { base: string };

function parseFile(path: string, base: string, division: Division): Parsed | null {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return null;
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const firstLine = text.split('\n', 1)[0]!.replace(/\r$/, '');
  if (firstLine !== '---') return null;
  let data: Record<string, unknown>;
  let content: string;
  try {
    const m = matter(text, { engines: ENGINES });
    data = m.data;
    content = m.content;
  } catch {
    return null;
  }
  const name = str(data.name);
  const description = str(data.description);
  if (!name || !description) return null;
  return {
    base,
    name,
    description: description.replace(/\s+/g, ' '),
    emoji: str(data.emoji) ?? FALLBACK_EMOJI,
    color: str(data.color) ?? division.color,
    vibe: str(data.vibe),
    division: division.slug,
    persona: content.trim(),
  };
}

export function parseRoster(repoDir: string): { agents: RosterAgent[]; divisions: Division[] } {
  const divisions = readDivisions(repoDir);
  const parsed: Parsed[] = [];
  for (const division of divisions) {
    const root = join(repoDir, division.slug);
    try {
      if (!lstatSync(root).isDirectory()) continue;
    } catch {
      continue;
    }
    for (const file of walk(root)) {
      const base = file.slice(file.lastIndexOf('/') + 1, -'.md'.length);
      const a = parseFile(file, base, division);
      if (a) parsed.push(a);
    }
  }
  const counts = new Map<string, number>();
  for (const a of parsed) counts.set(a.base, (counts.get(a.base) ?? 0) + 1);
  const agents = parsed.map(({ base, ...rest }) => ({
    ...rest,
    slug: (counts.get(base) ?? 0) > 1 ? `${rest.division}--${base}` : base,
  }));
  return { agents, divisions };
}
