import { ApprovalDecisionBody } from '@agent-office/shared';
import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../../app.js';
import { idParam, parseBody } from '../validate.js';

/** POST /api/approvals/:id: approve or deny. Only a pending approval can be resolved; a second answer is a 409. */
export function approvalRoutes(app: FastifyInstance, d: AppDeps): void {
  app.post('/api/approvals/:id', async (req) => {
    const b = parseBody(ApprovalDecisionBody, req.body);
    return d.approvals.resolve(idParam(req.params), b.decision, b.note);
  });
}
