import { createHash } from 'node:crypto';
import { createPatch } from 'diff';
import {
  DEFAULT_MODELS, PROVIDER_LABELS, RUNNABLE_PROVIDERS, isModelOf, isProvider,
  type Department, type EditAgentBody, type HireBody, type HiredAgent, type Provider,
} from '@agent-office/shared';
import { ConflictError, NotFoundError, ValidationError } from '../errors.js';
import type { EventBus } from '../events/bus.js';
import type { Roster } from '../roster/roster.js';
import type { AgentRow, Store } from '../store/types.js';

export type RosterLike = Pick<Roster, 'get' | 'divisions'>;

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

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
   * Departments with at least one hired agent, in division order. A division the roster no longer lists (or a
   * roster that failed to load) still shows: label = slug, colour = its first hired agent's, after the roster's.
   */
  departments(): Department[] {
    const rows = this.store.agents.list();
    const divs = this.roster.divisions();
    let nextOrder = divs.reduce((m, d) => Math.max(m, d.order), -1) + 1;
    const all = [...divs];
    for (const r of rows) {
      if (all.some((d) => d.slug === r.division)) continue;
      all.push({ slug: r.division, label: r.division, color: r.color, order: nextOrder++ });
    }
    return all
      .map((d) => ({
        division: d.slug,
        label: d.label,
        color: d.color,
        order: d.order,
        agentIds: rows
          .filter((r) => r.division === d.slug)
          .sort((a, b) => a.deskIndex - b.deskIndex)
          .map((r) => r.id),
      }))
      .filter((d) => d.agentIds.length > 0)
      .sort((a, b) => a.order - b.order);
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
    const used = new Set(this.store.agents.list().filter((a) => a.division === r.division).map((a) => a.deskIndex));
    let deskIndex = 0;
    while (used.has(deskIndex)) deskIndex++;
    const row = this.store.agents.insert({
      rosterSlug: r.slug,
      division: r.division,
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
    this.activeRow(id);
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
