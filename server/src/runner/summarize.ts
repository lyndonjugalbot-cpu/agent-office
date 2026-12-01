import { isAbsolute, relative, resolve, sep } from 'node:path';
import type { ToolNames } from '../gate/findings.js';

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const lines = (s: string): number => (s === '' ? 0 : s.split('\n').length);

// Relative to the project root only when the file is inside it; otherwise shown as given.
function show(p: string, roots: string[]): string {
  for (const root of roots) {
    const rel = relative(root, resolve(root, p));
    if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) continue;
    return rel;
  }
  return p;
}

export function summarizeToolUse(toolName: string, input: Record<string, unknown>, projectRoot: string | string[], names: ToolNames): string {
  const fallback = `Used ${toolName}`;
  try {
    const roots = Array.isArray(projectRoot) ? projectRoot : [projectRoot];
    const inp = input ?? {};
    const path = str(inp.file_path) ?? str(inp.path);
    switch (toolName) {
      case names.edit: {
        const o = str(inp.old_string);
        const n = str(inp.new_string);
        if (path === null || o === null || n === null) return fallback;
        return `Edited ${show(path, roots)} (+${lines(n)} −${lines(o)})`;
      }
      case names.write: {
        const c = str(inp.content);
        if (path === null || c === null) return fallback;
        return `Wrote ${show(path, roots)} (${lines(c)} lines)`;
      }
      case names.read:
        return path === null ? fallback : `Read ${show(path, roots)}`;
      case names.bash: {
        const c = str(inp.command);
        return c === null ? fallback : `Ran \`${c.slice(0, 80)}\``;
      }
      case names.webSearch: {
        const q = str(inp.query);
        return q === null ? fallback : `Searched the web for “${q}”`;
      }
      case names.webFetch: {
        const u = str(inp.url);
        return u === null ? fallback : `Opened ${u}`;
      }
      case names.glob:
      case names.grep: {
        const p = str(inp.pattern);
        return p === null ? fallback : `Searched files for “${p}”`;
      }
      default:
        return fallback;
    }
  } catch {
    return fallback;
  }
}
