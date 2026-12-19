import path from 'node:path';
import { blockedResult, firstBlocked } from './blocked.js';
import { isInside, resolvePaths } from './paths.js';
import type { Classification, GateContext, ToolCall } from './types.js';

const ask11 = (toolName: string, reason: string): Classification => ({
  decision: 'ask',
  rule: 11,
  reason,
  summary: `Use the ${toolName} tool`,
});

/** Static prefix of a glob pattern: everything before the first `*`, `?`, `[` or `{`. */
function staticPrefix(pattern: string): string {
  const i = pattern.search(/[*?[{]/);
  return i === -1 ? pattern : pattern.slice(0, i);
}

const MAX_BRACE_EXPANSIONS = 256;
const SIMPLE_RANGE = /^(?:-?\d+\.\.-?\d+|[A-Za-z]\.\.[A-Za-z])(?:\.\.-?\d+)?$/;

/**
 * Brace expansions of a glob pattern (as the Glob tool's matcher builds them), over-approximated for finding `..`
 * segments: undefined when there are too many or a group is a range other than digits or letters. Unbalanced
 * braces stay literal.
 */
function expandBraces(p: string, out: string[] = []): string[] | undefined {
  let open = -1;
  let depth = 0;
  for (let i = 0; i < p.length; i++) {
    if (p[i] === '{') {
      if (depth++ === 0) open = i;
    } else if (p[i] === '}' && depth > 0 && --depth === 0) {
      const body = p.slice(open + 1, i);
      const alts: string[] = [];
      let d = 0;
      let start = 0;
      for (let j = 0; j < body.length; j++) {
        if (body[j] === '{') d++;
        else if (body[j] === '}') d--;
        else if (body[j] === ',' && d === 0) {
          alts.push(body.slice(start, j));
          start = j + 1;
        }
      }
      alts.push(body.slice(start));
      if (alts.length === 1 && body.includes('..') && !SIMPLE_RANGE.test(body)) return undefined;
      const head = p.slice(0, open);
      const tail = p.slice(i + 1);
      // A group without a comma is literal (or a range); dropping its braces over-approximates either.
      for (const alt of alts) {
        if (expandBraces(head + alt + tail, out) === undefined || out.length > MAX_BRACE_EXPANSIONS) return undefined;
      }
      return out;
    }
  }
  out.push(p);
  return out;
}

/** A Glob pattern that may build a `..` segment (directly, through braces) or hides one behind an escape. */
function mayReachUp(pattern: string): boolean {
  if (pattern.includes('\\')) return true;
  const all = expandBraces(pattern);
  return all === undefined || all.some((x) => /(^|\/)\.\.(\/|$)/.test(x));
}

/**
 * True when `p` is a resolved file inside the active Claude session's `tool-results/` folder
 * (`<claudeConfigDir>/projects/<encoded-cwd>/<sessionId>/tool-results/<file>`). Never matches
 * other sessions, transcripts, config files, parent directories, or symlinks escaping the folder.
 */
function isSessionToolResult(p: string, ctx: GateContext): boolean {
  const scope = ctx.toolResults;
  if (!scope) return false;
  const sid = scope.sessionId();
  if (!sid || /[/\\]/.test(sid) || sid === '.' || sid === '..') return false;
  if (!isInside(p, scope.projectsDir) || p === scope.projectsDir) return false;
  const rel = path.relative(scope.projectsDir, p);
  const segs = rel.split(/[\\/]+/).filter(Boolean);
  if (segs.length < 4 || segs.some((s) => s === '.' || s === '..')) return false;
  const eq = (a: string, b: string) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
  return eq(segs[1]!, sid) && eq(segs[2]!, 'tool-results');
}

function findBlocked(raws: string[], ctx: GateContext): string | undefined {
  return firstBlocked(raws.flatMap((r) => resolvePaths(r, ctx)), ctx);
}

function pathLikeValues(input: Record<string, unknown>): string[] {
  return Object.entries(input)
    .filter((e): e is [string, string] => typeof e[1] === 'string' && e[1] !== '')
    .filter(([k, v]) => /path|file|dir/i.test(k) || /^(?:[/~]|[A-Za-z]:[\\/])/.test(v))
    .map(([, v]) => v);
}

/** Classify every tool except Bash (spec §8.1 rules 1-4 and 11). */
export function classifyTool(call: ToolCall, ctx: GateContext): Classification {
  const { toolName, input } = call;
  const n = ctx.toolNames;

  if (toolName === n.webSearch || toolName === n.webFetch) {
    return { decision: 'allow', rule: 4, reason: 'Web tools do not touch local files.', summary: `Use the ${toolName} tool` };
  }

  let raws: string[];
  let dotdotPattern = false;
  if (toolName === n.read || toolName === n.write || toolName === n.edit || toolName === n.notebookEdit) {
    const field = toolName === n.notebookEdit ? 'notebook_path' : 'file_path';
    const v = input[field];
    if (typeof v !== 'string' || v === '') return ask11(toolName, `Missing or invalid ${field}.`);
    raws = [v];
  } else if (toolName === n.glob || toolName === n.grep) {
    const v = input.path;
    if (v !== undefined && typeof v !== 'string') return ask11(toolName, 'Invalid path.');
    const searchPath = v === undefined || v === '' ? ctx.cwd : v;
    raws = [searchPath];
    // Grep's `glob` param only filters within the search path, so it needs no check.
    if (toolName === n.glob && typeof input.pattern === 'string') {
      dotdotPattern = /(^|[/{,])\.\.([/},]|$)/.test(input.pattern) || mayReachUp(input.pattern);
      const prefix = staticPrefix(input.pattern);
      if (prefix !== '') raws.push(/^(?:[/~]|[A-Za-z]:[\\/])/.test(prefix) ? prefix : `${searchPath}/${prefix}`);
    }
  } else {
    // Unknown tool (MCP, subagent, Bash passed here): path-like string inputs still hit rule 1.
    const hit = findBlocked(pathLikeValues(input), ctx);
    return hit !== undefined ? blockedResult(hit) : ask11(toolName, 'No rule covers this tool, so the owner decides.');
  }

  const resolved = raws.flatMap((r) => resolvePaths(r, ctx));

  if ((toolName === n.read || toolName === n.grep) && resolved.length > 0 && resolved.every((p) => isSessionToolResult(p, ctx))) {
    return {
      decision: 'allow',
      rule: 2,
      reason: "Reading this session's saved tool output.",
      summary: `Use the ${toolName} tool on saved tool output`,
    };
  }

  const blocked = firstBlocked(resolved, ctx);
  if (blocked !== undefined) return blockedResult(blocked);

  const outside = resolved.find((p) => !isInside(p, ctx.projectRoot));
  if (outside !== undefined) {
    return {
      decision: 'ask',
      rule: 3,
      reason: 'A path resolves outside the project folder.',
      summary: `Read or change a file outside the project: ${outside}`,
    };
  }

  if (dotdotPattern) {
    return {
      decision: 'ask',
      rule: 3,
      reason: 'The glob pattern may contain a .. segment, so it may reach outside the project folder.',
      summary: `Read or change a file outside the project: ${String(input.pattern)}`,
    };
  }

  return { decision: 'allow', rule: 2, reason: 'Every path is inside the project folder.', summary: `Use the ${toolName} tool inside the project` };
}
