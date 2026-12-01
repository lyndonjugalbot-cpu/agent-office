import type { FastifyInstance } from 'fastify';
import type { EventBus } from '../events/bus.js';

/**
 * `/ws`: streams every ServerEvent to each connected client as JSON (spec §9). The upgrade request passes the same
 * host and origin guards as HTTP (registered as an onRequest hook). After reconnecting, clients refetch /api/state.
 */
export function registerWs(app: FastifyInstance, events: EventBus): void {
  app.get('/ws', { websocket: true }, (socket) => {
    const off = events.subscribe((e) => {
      if (socket.readyState !== socket.OPEN) return;
      socket.send(JSON.stringify(e), (err) => {
        if (err) socket.terminate();
      });
    });
    socket.on('close', off);
    socket.on('error', () => {
      off();
      socket.terminate();
    });
    // Clients only listen; anything they send is ignored.
  });
}
