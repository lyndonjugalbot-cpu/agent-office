import { existsSync, statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import type { CreateProjectBody, EditProjectBody, Project } from '@agent-office/shared';
import { ConflictError, NotFoundError, ValidationError } from '../errors.js';
import type { EventBus } from '../events/bus.js';
import { isInside, resolvePath } from '../gate/paths.js';
import type { GitRunner } from '../git.js';
import type { ProjectRow, Store } from '../store/types.js';

const BLOCKED_MSG = "This folder can't be a project because it holds the app's own data or your Claude settings.";

const isDir = (p: string) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

export class Projects {
  private readonly store: Store;
  private readonly events: EventBus;
  private readonly git: GitRunner;
  private readonly blockedRoots: string[];
  private readonly home: string;

  constructor(d: { store: Store; events: EventBus; git: GitRunner; blockedRoots: string[]; home: string; now?: () => Date }) {
    this.store = d.store;
    this.events = d.events;
    this.git = d.git;
    this.blockedRoots = d.blockedRoots;
    this.home = d.home;
    this.now = d.now ?? (() => new Date());
  }
  private readonly now: () => Date;

  private view(r: ProjectRow): Project {
    return { ...r, folderExists: isDir(r.folderPath), hasGit: existsSync(join(r.folderPath, '.git')) };
  }

  /** Validates a folder and returns its resolved real path. */
  private checkFolder(raw: string): string {
    if (!isAbsolute(raw)) throw new ValidationError('Folder not found or not a directory');
    const ctx = { cwd: '/', home: this.home };
    const p = resolvePath(raw, ctx);
    if (!isDir(p)) throw new ValidationError('Folder not found or not a directory');
    const hit =
      p === '/' ||
      this.blockedRoots.some((b) => {
        const rb = resolvePath(b, ctx);
        return isInside(p, rb) || isInside(rb, p);
      });
    if (hit) throw new ValidationError(BLOCKED_MSG);
    return p;
  }

  private changed(): void {
    this.events.emit({ type: 'project.updated', projects: this.list() });
  }

  list(): Project[] {
    return this.store.projects.list().map((r) => this.view(r));
  }

  get(id: number): Project {
    const r = this.store.projects.get(id);
    if (!r) throw new NotFoundError('Project not found');
    return this.view(r);
  }

  create(b: CreateProjectBody): Project {
    const folderPath = this.checkFolder(b.folderPath);
    const row = this.store.projects.insert({ name: b.name, folderPath, brief: b.brief, createdAt: this.now().toISOString() });
    this.changed();
    return this.view(row);
  }

  edit(id: number, b: EditProjectBody): Project {
    this.get(id);
    const patch: Partial<ProjectRow> = {};
    if (b.name !== undefined) patch.name = b.name;
    if (b.brief !== undefined) patch.brief = b.brief;
    if (b.folderPath !== undefined) patch.folderPath = this.checkFolder(b.folderPath);
    const row = this.store.projects.update(id, patch);
    this.changed();
    return this.view(row);
  }

  async gitInit(id: number): Promise<Project> {
    const p = this.get(id);
    if (p.hasGit) throw new ConflictError('Project already uses git');
    await this.git(['init'], p.folderPath);
    this.changed();
    return this.get(id);
  }
}
