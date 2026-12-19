/** Anthropic API keys and OAuth tokens (sk-ant-api03-…, sk-ant-oat01-…). */
export const SECRET_PATTERN = /sk-ant-[A-Za-z0-9_-]+/g;

/** The value with every Anthropic secret in any string (nested in arrays and plain objects too) replaced by [redacted]. */
export function redactSecrets<T>(v: T): T {
  const walk = (x: unknown): unknown =>
    typeof x === 'string' ? x.replace(SECRET_PATTERN, '[redacted]')
    : Array.isArray(x) ? x.map(walk)
    : x !== null && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, val]) => [k, walk(val)]))
    : x;
  return walk(v) as T;
}
