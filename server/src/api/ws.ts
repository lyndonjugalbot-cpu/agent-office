import type { ServerEvent } from '@agent-office/shared';
import type { FastifyInstance } from 'fastify';
import type { EventBus } from '../events/bus.js';

/** A client this far behind (unsent bytes) is dropped rather than buffered without bound; it reconnects and refetches. */
export const MAX_BUFFERED_BYTES = 4 * 1024 * 1024;

type EventSocket = {
  readonly OPEN: number;
  readonly readyState: number;
  readonly bufferedAmount: number;
  send(data: string, cb?: (err?: Error) => void): void;
  terminate(): void;
};

/** Sends one event as JSON. Returns false when the socket is not open or was terminated for falling too far behind. */
export function sendEvent(socket: EventSocket, e: ServerEvent): boolean {
  if (socket.readyState !== socket.OPEN) return false;
  if (socket.bufferedAmount > MAX_BUFFERED_BYTES) {
    socket.terminate();
    return false;
  }
  socket.send(JSON.stringify(e), (err) => {
    if (err) socket.terminate();
  });
  return true;
}

/**
 * `/ws`: streams every ServerEvent to each connected client as JSON (spec §9). The upgrade request passes the same
 * host and origin guards as HTTP (registered as an onRequest hook). After reconnecting, clients refetch /api/state.
 */
export function registerWs(app: FastifyInstance, events: EventBus): void {
  app.get(
    '/ws',
    {
      websocket: true,
      // A plain GET (no upgrade) gets the same JSON 404 as any unknown route, not the plugin's empty one.
      preHandler: async (req, reply) => {
        if (!req.ws) return reply.code(404).send({ error: 'Not found' });
      },
    },
    (socket) => {
      const off = events.subscribe((e) => {
        if (!sendEvent(socket, e)) off();
      });
      socket.on('close', off);
      socket.on('error', () => {
        off();
        socket.terminate();
      });
      // Clients only listen; anything they send is ignored.
    },
  );
}
