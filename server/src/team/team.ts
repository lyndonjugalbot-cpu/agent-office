import { createHash } from 'node:crypto';
import { createPatch } from 'diff';
import {
  CEO_COLOR, CEO_DIVISION, CEO_EMOJI, CEO_NICKNAME, CEO_ROSTER_SLUG, DEFAULT_DEPARTMENT_COLOR, DEFAULT_MODELS, DEPARTMENT_TEMPLATES, LOBBY_DIVISION, LOBBY_MAX_AGENTS, PROVIDER_LABELS, RUNNABLE_PROVIDERS, isCeo, isModelOf, isProvider,
  type CreateDepartmentBody, type Department, type EditAgentBody, type EditDepartmentBody, type HireBody, type HiredAgent, type Provider,
} from '@agent-office/shared';
import { CEO_PERSONA } from '../ceo/plan.js';
import { ConflictError, NotFoundError, ValidationError } from '../errors.js';
import type { EventBus } from '../events/bus.js';
import type { Roster } from '../roster/roster.js';
import type { AgentRow, Store } from '../store/types.js';

export type RosterLike = Pick<Roster, 'get' | 'divisions'>;

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const slugify = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'department';
const templateFor = (slug: string): string =>
  (DEPARTMENT_TEMPLATES as readonly string[]).includes(slug) ? slug : 'default';

/** A stored provider the app doesn't know (a later version's, or hand-edited) reads as Claude. */
export const asProvider = (v: string): Provider => (isProvider(v) ? v : 'claude');

function mustRun(p: Provider): void {
  if (!RUNNABLE_PROVIDERS.includes(p)) throw new ValidationError(`${PROVIDER_LABELS[p]} agents are coming soon.`);
}

function mustMatch(p: Provider, model: string): void {
  if (!isModelOf(p, model)) throw new ValidationError(`${model} isn't a ${PROVIDER_LABELS[p]} model.`);
}

export class Team {
  private readonly store: Store;
  private readonly roster: RosterLike;
  private readonly events: EventBus;
  private readonly now: () => Date;

  constructor(d: { store: Store; roster: RosterLike; events: EventBus; now?: () => Date }) {
    this.store = d.store;
    this.roster = d.roster;
    this.events = d.events;
    this.now = d.now ?? (() => new Date());
  }

  private view(row: AgentRow): HiredAgent {
    const { personaSnapshot: _s, ...rest } = row;
    const current = this.roster.get(row.rosterSlug);
    return { ...rest, provider: asProvider(row.provider), personaUpdateAvailable: current !== undefined && sha256(current.persona) !== row.personaHash };
  }

  list(): HiredAgent[] {
    return this.store.agents.list().map((r) => this.view(r));
  }

  /**
   * All user-created departments (including empty ones) plus any staffed roster divisions not yet materialized
   * in the `departments` table.
   */
  departments(): Department[] {
    const rows = this.store.agents.list();
    const stored = this.store.departments.list();
    const divs = this.roster.divisions();
    const bySlug = new Map<string, { slug: string; label: string; color: string; template?: string; order: number; explicit: boolean }>();

    for (const d of stored) {
      bySlug.set(d.slug, { slug: d.slug, label: d.label, color: d.color, template: d.template, order: d.sortOrder, explicit: true });
    }
    let nextOrder = Math.max(
      stored.reduce((m, d) => Math.max(m, d.sortOrder), -1),
      divs.reduce((m, d) => Math.max(m, d.order), -1),
    ) + 1;

    for (const d of divs) {
      if (!bySlug.has(d.slug)) {
        bySlug.set(d.slug, { slug: d.slug, label: d.label, color: d.color, order: d.order, explicit: false });
      }
    }
    for (const r of rows) {
      if (r.division === LOBBY_DIVISION || r.division === CEO_DIVISION) continue;
      if (!bySlug.has(r.division)) {
        bySlug.set(r.division, { slug: r.division, label: r.division, color: r.color, order: nextOrder++, explicit: false });
      }
    }

    return [...bySlug.values()]
      .map((d) => ({
        division: d.slug,
        label: d.label,
        color: d.color,
        ...(d.template !== undefined ? { template: d.template } : {}),
        order: d.order,
        agentIds: rows
          .filter((r) => r.division === d.slug)
          .sort((a, b) => a.deskIndex - b.deskIndex)
          .map((r) => r.id),
        _explicit: d.explicit,
      }))
      .filter((d) => d._explicit || d.agentIds.length > 0)
      .sort((a, b) => a.order - b.order)
      .map(({ _explicit: _, ...rest }) => rest);
  }

  createDepartment(b: CreateDepartmentBody): Department {
    const existing = new Set([
      LOBBY_DIVISION,
      ...this.store.departments.list().map((d) => d.slug),
      ...this.store.agents.list().map((a) => a.division),
    ]);
    const base = slugify(b.label);
    let slug = base;
    let n = 2;
    while (existing.has(slug)) slug = `${base}-${n++}`;
    const maxOrder = this.departments().reduce((m, d) => Math.max(m, d.order), -1);
    this.store.departments.insert({
      slug,
      label: b.label,
      color: b.color ?? DEFAULT_DEPARTMENT_COLOR,
      template: b.template,
      sortOrder: maxOrder + 1,
      createdAt: this.now().toISOString(),
    });
    this.changed();
    return this.departments().find((d) => d.division === slug)!;
  }

  editDepartment(slug: string, b: EditDepartmentBody): Department {
    if (slug === LOBBY_DIVISION || slug === CEO_DIVISION) throw new NotFoundError('Department not found');
    const existing = this.store.departments.get(slug);
    if (!existing) {
      const current = this.departments().find((d) => d.division === slug);
      if (!current) throw new NotFoundError('Department not found');
      this.store.departments.insert({
        slug,
        label: b.label ?? current.label,
        color: b.color ?? current.color,
        template: b.template ?? current.template ?? templateFor(slug),
        sortOrder: b.order ?? current.order,
        createdAt: this.now().toISOString(),
      });
    } else {
      this.store.departments.update(slug, {
        ...(b.label !== undefined ? { label: b.label } : {}),
        ...(b.color !== undefined ? { color: b.color } : {}),
        ...(b.template !== undefined ? { template: b.template } : {}),
        ...(b.order !== undefined ? { sortOrder: b.order } : {}),
      });
    }
    this.changed();
    return this.departments().find((d) => d.division === slug)!;
  }

  removeDepartment(slug: string, o: { force?: boolean; onBeforeFire?: (agentId: number) => void } = {}): void {
    if (slug === LOBBY_DIVISION || slug === CEO_DIVISION) throw new NotFoundError('Department not found');
    const stored = this.store.departments.get(slug);
    const active = this.store.agents.list().filter((a) => a.division === slug);
    if (!stored && active.length === 0) throw new NotFoundError('Department not found');
    if (active.length > 0 && !o.force) {
      throw new ConflictError(`Department has ${active.length} active agent${active.length === 1 ? '' : 's'}. Confirm removal to fire them too.`);
    }
    for (const a of active) {
      o.onBeforeFire?.(a.id);
      this.store.agents.update(a.id, { firedAt: this.now().toISOString() });
    }
    if (stored) this.store.departments.remove(slug);
    this.changed();
  }

  /**
   * Makes sure the one CEO exists (CEO spec §4): created on the first start, and given the newest built-in persona on
   * every start. The owner's own changes (nickname, provider, model, extra instructions) stay.
   */
  ensureCeo(): AgentRow {
    const hash = sha256(CEO_PERSONA);
    const found = this.store.agents.list().find((a) => a.division === CEO_DIVISION);
    if (found) {
      return found.personaHash === hash ? found : this.store.agents.update(found.id, { personaSnapshot: CEO_PERSONA, personaHash: hash });
    }
    const row = this.store.agents.insert({
      rosterSlug: CEO_ROSTER_SLUG, division: CEO_DIVISION, nickname: CEO_NICKNAME, emoji: CEO_EMOJI, color: CEO_COLOR,
      provider: 'claude', model: DEFAULT_MODELS.claude, personaHash: hash, personaSnapshot: CEO_PERSONA, extraInstructions: '',
      deskIndex: 0, hiredAt: this.now().toISOString(), firedAt: null,
    });
    this.changed();
    return row;
  }

  /** The CEO's row. */
  ceo(): AgentRow {
    const row = this.store.agents.list().find((a) => a.division === CEO_DIVISION);
    if (!row) throw new NotFoundError('The CEO is missing');
    return row;
  }

  getRow(id: number): AgentRow {
    const row = this.store.agents.get(id);
    if (!row) throw new NotFoundError('Agent not found');
    return row;
  }

  /** The row of an agent that has not been fired. */
  private activeRow(id: number): AgentRow {
    const row = this.getRow(id);
    if (row.firedAt !== null) throw new ConflictError('Agent has been fired');
    return row;
  }

  private changed(): void {
    this.events.emit({ type: 'team.updated', team: this.list(), departments: this.departments() });
  }

  hire(b: HireBody): HiredAgent {
    const r = this.roster.get(b.slug);
    if (!r) throw new NotFoundError('That agent is not in the roster');
    mustRun(b.provider);
    const model = b.model ?? DEFAULT_MODELS[b.provider];
    mustMatch(b.provider, model);
    const targetDivision = b.department ?? r.division;
    if (targetDivision === CEO_DIVISION) throw new NotFoundError('Department not found');
    if (targetDivision === LOBBY_DIVISION) {
      const lobbyCount = this.store.agents.list().filter((a) => a.division === LOBBY_DIVISION).length;
      if (lobbyCount >= LOBBY_MAX_AGENTS) {
        throw new ConflictError(`The lobby already has ${LOBBY_MAX_AGENTS} agents (all seats are taken).`);
      }
    } else if (b.department !== undefined) {
      const known =
        this.store.departments.get(b.department) !== undefined ||
        this.roster.divisions().some((d) => d.slug === b.department) ||
        this.store.agents.list().some((a) => a.division === b.department);
      if (!known) throw new NotFoundError('Department not found');
    }
    const used = new Set(this.store.agents.list().filter((a) => a.division === targetDivision).map((a) => a.deskIndex));
    let deskIndex = 0;
    while (used.has(deskIndex)) deskIndex++;
    const row = this.store.agents.insert({
      rosterSlug: r.slug,
      division: targetDivision,
      nickname: b.nickname ?? r.name,
      emoji: r.emoji,
      color: r.color,
      provider: b.provider,
      model,
      personaHash: sha256(r.persona),
      personaSnapshot: r.persona,
      extraInstructions: b.extraInstructions,
      deskIndex,
      hiredAt: this.now().toISOString(),
      firedAt: null,
    });
    this.changed();
    return this.view(row);
  }

  edit(id: number, b: EditAgentBody): HiredAgent {
    const row = this.activeRow(id);
    const patch: Partial<AgentRow> = {};
    if (b.nickname !== undefined) patch.nickname = b.nickname;
    const was = asProvider(row.provider);
    const provider = b.provider ?? was;
    if (provider !== was) mustRun(provider);
    if (b.provider !== undefined || b.model !== undefined) {
      const model = b.model ?? (provider !== was ? DEFAULT_MODELS[provider] : row.model);
      mustMatch(provider, model);
      patch.provider = provider;
      patch.model = model;
    }
    if (b.extraInstructions !== undefined) patch.extraInstructions = b.extraInstructions;
    const updated = this.store.agents.update(id, patch);
    this.changed();
    return this.view(updated);
  }

  fire(id: number): void {
    if (isCeo(this.activeRow(id))) throw new ConflictError("The CEO can't be fired.");
    // A task waiting for the plan counts: it resumes by itself at the reset.
    const busy = this.store.tasks.list({ agentId: id, statuses: ['queued', 'working', 'waiting_for_you', 'waiting_for_plan'], limit: 1 });
    if (busy.length > 0) throw new ConflictError('Agent has queued or active tasks');
    this.store.agents.update(id, { firedAt: this.now().toISOString() });
    this.changed();
  }

  personaDiff(id: number): { current: string; latest: string; patch: string } {
    const row = this.getRow(id);
    const latest = this.roster.get(row.rosterSlug);
    if (!latest) throw new NotFoundError('That agent is no longer in the roster');
    return {
      current: row.personaSnapshot,
      latest: latest.persona,
      patch: createPatch(row.nickname, row.personaSnapshot, latest.persona, 'hired', 'latest'),
    };
  }

  acceptPersonaUpdate(id: number): HiredAgent {
    const row = this.activeRow(id);
    const latest = this.roster.get(row.rosterSlug);
    if (!latest) throw new NotFoundError('That agent is no longer in the roster');
    const updated = this.store.agents.update(id, { personaSnapshot: latest.persona, personaHash: sha256(latest.persona) });
    this.changed();
    return this.view(updated);
  }
}
