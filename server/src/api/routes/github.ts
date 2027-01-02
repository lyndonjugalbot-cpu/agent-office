import { existsSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../../app.js';
import { NotFoundError } from '../../errors.js';
import { NO_FOLDER, NO_REPO, repoOf } from '../../github/repo.js';
import { idParam } from '../validate.js';

/** The GitHub sign-in, and which repo a project belongs to (GitHub trigger spec §10). */
export function githubRoutes(app: FastifyInstance, d: AppDeps): void {
  app.post('/api/github/status', async () => d.githubAccount.check());
  app.post('/api/github/sign-in', async () => d.githubAccount.signIn());
  app.post('/api/github/sign-in/cancel', async () => d.githubAccount.cancelSignIn());

  app.get('/api/projects/:id/repo', async (req): Promise<{ repo: string | null; problem: string | null }> => {
    const project = d.store.projects.get(idParam(req.params));
    if (!project) throw new NotFoundError('There is no such project');
    if (!existsSync(project.folderPath)) return { repo: null, problem: NO_FOLDER };
    const repo = await repoOf(project.folderPath);
    return { repo, problem: repo ? null : NO_REPO };
  });
}
