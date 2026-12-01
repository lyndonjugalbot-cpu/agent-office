import { existsSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import type { AppDeps } from '../app.js';
import { AbortError, ConflictError, NotFoundError, ValidationError } from '../errors.js';
import { registerGuards } from './guards.js';
import { approvalRoutes } from './routes/approvals.js';
import { fsRoutes } from './routes/fs.js';
import { projectRoutes } from './routes/projects.js';
import { rosterRoutes } from './routes/roster.js';
import { settingsRoutes } from './routes/settings.js';
import { stateRoutes } from './routes/state.js';
import { taskRoutes } from './routes/tasks.js';
import { teamRoutes } from './routes/team.js';
import { registerWs } from './ws.js';

export const GENERIC_ERROR = 'Something went wrong.';

/** The app's own errors carry the HTTP status to answer with, and a message written for the owner. */
const APP_ERRORS = [NotFoundError, ConflictError, ValidationError, AbortError];
const isAppError = (e: unknown): e is Error & { status: number } => APP_ERRORS.some((C) => e instanceof C);

/**
 * The local REST + WebSocket API (spec §9). `port` is the port clients reach the server on and the one the host and
 * origin guards allow; 0 means "whichever port it ends up listening on" (tests). `webDist`, when it exists, is served
 * with an SPA fallback (production).
 */
export async function buildServer(deps: AppDeps, o: { port: number; dev: boolean; webDist?: string }): Promise<FastifyInstance> {
  // No request logging: request bodies (the API key on PUT /api/settings) must never reach a log.
  const app = Fastify({ logger: false });

  // The websocket plugin first: its onRequest hook marks upgrade requests, so a socket refused by the guards below
  // is still destroyed once the 403 is written (otherwise it would hang open).
  await app.register(fastifyWebsocket, { options: { maxPayload: 64 * 1024 } });

  const port = (): number => o.port || ((app.server.address() as AddressInfo | null)?.port ?? 0);
  registerGuards(app, { port, dev: o.dev });

  // JSON with prototype-poisoning protection; an empty body (e.g. POST /api/tasks/:id/stop) parses as undefined.
  const json = app.getDefaultJsonParser('error', 'error');
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    const text = typeof body === 'string' ? body : body.toString('utf8');
    if (text.trim() === '') return done(null, undefined);
    json(req, text, done);
  });

  app.setErrorHandler((err: FastifyError, _req, reply) => {
    if (isAppError(err)) return reply.code(err.status).send({ error: err.message });
    const status = err.statusCode;
    if (typeof status === 'number' && status >= 400 && status < 500) return reply.code(status).send({ error: err.message });
    console.error('API request failed:', err);
    return reply.code(500).send({ error: GENERIC_ERROR });
  });

  registerWs(app, deps.events);

  for (const routes of [stateRoutes, rosterRoutes, teamRoutes, projectRoutes, fsRoutes, taskRoutes, approvalRoutes, settingsRoutes]) {
    routes(app, deps);
  }

  const spa = o.webDist !== undefined && existsSync(o.webDist);
  if (spa) await app.register(fastifyStatic, { root: o.webDist!, wildcard: true });

  app.setNotFoundHandler((req, reply) => {
    const path = req.url.split('?')[0] ?? '';
    if (spa && req.method === 'GET' && !path.startsWith('/api/') && path !== '/api' && path !== '/ws') {
      return reply.type('text/html').sendFile('index.html');
    }
    return reply.code(404).send({ error: 'Not found' });
  });

  return app;
}
