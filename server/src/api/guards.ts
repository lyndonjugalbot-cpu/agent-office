import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** Agent Office's own Vite dev server (pinned with strictPort in web/vite.config), allowed only in dev mode (R40). */
export const VITE_DEV_HOST = 'localhost:7421';

/** Dev mode is opt-in (R40): only AGENT_OFFICE_DEV=1, which the server's `dev` script sets. */
export function devMode(env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env): boolean {
  return env.AGENT_OFFICE_DEV === '1';
}

/**
 * The hosts this server answers to (spec §9): localhost:<port> and 127.0.0.1:<port>, plus the Vite dev server in dev.
 * Guards against DNS rebinding.
 */
export function allowedHosts(port: number, dev: boolean): string[] {
  return [`localhost:${port}`, `127.0.0.1:${port}`, ...(dev ? [VITE_DEV_HOST] : [])];
}

export function allowedOrigins(port: number, dev: boolean): string[] {
  return allowedHosts(port, dev).map((h) => `http://${h}`);
}

const header = (req: FastifyRequest, name: string): string | undefined => {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
};

/** Why a request is refused, or null when it may go on. Exported for the tests and the WebSocket upgrade. */
export function checkRequest(
  req: FastifyRequest,
  port: number,
  dev: boolean,
): { status: 403 | 415; error: string } | null {
  const host = header(req, 'host')?.toLowerCase();
  if (!host || !allowedHosts(port, dev).includes(host)) return { status: 403, error: 'Forbidden host' };
  const origin = header(req, 'origin');
  if (origin !== undefined && !allowedOrigins(port, dev).includes(origin.toLowerCase())) return { status: 403, error: 'Forbidden origin' };
  if (WRITE_METHODS.has(req.method) && !(header(req, 'content-type') ?? '').toLowerCase().startsWith('application/json')) {
    return { status: 415, error: 'Requests that change data must use Content-Type: application/json' };
  }
  return null;
}

/** The cookie that carries the access key. Only the desktop app's own window has it. */
export const ACCESS_COOKIE = 'agent_office_key';

const digest = (s: string): Buffer => createHash('sha256').update(s).digest();

/** Whether the request carries the access key. Digests are compared, so neither length nor content shows in the timing. */
export function hasAccess(req: FastifyRequest, key: string): boolean {
  const cookie = (header(req, 'cookie') ?? '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${ACCESS_COOKIE}=`));
  if (cookie === undefined || key === '') return false;
  return timingSafeEqual(digest(cookie.slice(ACCESS_COOKIE.length + 1)), digest(key));
}

/**
 * The API and the WebSocket need the key; the page and its files hold no data. Decided by the route that matched,
 * never by the address as written: the router decodes it, so `/%61pi/state` is `/api/state` too.
 */
const needsAccess = (req: FastifyRequest): boolean => {
  const route = req.routeOptions.url;
  return route !== undefined && (route.startsWith('/api') || route === '/ws');
};

/**
 * Host, Origin and content-type guards on every request, the WebSocket upgrade included (it is a routed GET).
 * `port` is a function so a server started on port 0 (tests) checks against the port it really listens on.
 * With `accessKey`, the API answers only requests that carry it: other programs on this computer, an agent's commands
 * included, can reach the port but not the API.
 */
export function registerGuards(app: FastifyInstance, o: { port: () => number; dev: boolean; accessKey?: string }): void {
  app.addHook('onRequest', async (req: FastifyRequest, reply: FastifyReply) => {
    const refusal = checkRequest(req, o.port(), o.dev);
    if (refusal) return reply.code(refusal.status).send({ error: refusal.error });
    if (o.accessKey !== undefined && needsAccess(req) && !hasAccess(req, o.accessKey)) return reply.code(401).send({ error: 'Not allowed' });
  });
}
