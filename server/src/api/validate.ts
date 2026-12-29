import { ValidationError } from '../errors.js';

/**
 * The part of a zod schema this needs. Structural on purpose: shared uses zod 3 while the Agent SDK pulls zod 4,
 * so the server never relies on `instanceof ZodError` or on importing zod itself.
 */
export interface Schema<T> {
  safeParse(x: unknown):
    | { success: true; data: T }
    | { success: false; error: { issues: Array<{ path: Array<string | number>; message: string }> } };
}

/** Validates a request body with a schema from @agent-office/shared; a failure is a 400 ValidationError. */
export function parseBody<T>(schema: Schema<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (r.success) return r.data;
  const issue = r.error.issues[0];
  const where = issue && issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
  throw new ValidationError(`Invalid request: ${where}${issue?.message ?? 'bad input'}`);
}

/** A positive integer id from a route param or query value; anything else is a 400. */
export function parseId(raw: unknown, what = 'id'): number {
  const s = typeof raw === 'string' ? raw : '';
  if (!/^[1-9]\d{0,15}$/.test(s)) throw new ValidationError(`Invalid ${what}`);
  return Number(s);
}

/** An optional single-valued query string parameter (a repeated parameter is a 400). */
export function queryString(q: unknown, name: string): string | undefined {
  const v = (q as Record<string, unknown> | undefined)?.[name];
  if (v === undefined) return undefined;
  if (typeof v !== 'string') throw new ValidationError(`Invalid ${name}`);
  return v;
}

/** An optional id from the query string. */
export function queryId(q: unknown, name: string): number | undefined {
  const v = queryString(q, name);
  return v === undefined ? undefined : parseId(v, name);
}

/** An optional `true` or `false` from the query string. */
export function queryBoolean(q: unknown, name: string): boolean | undefined {
  const v = queryString(q, name);
  if (v !== undefined && v !== 'true' && v !== 'false') throw new ValidationError(`Invalid ${name}`);
  return v === undefined ? undefined : v === 'true';
}

/** The `:id` route parameter. */
export const idParam = (params: unknown): number => parseId((params as { id?: unknown }).id);
