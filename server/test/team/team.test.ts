import { beforeEach, describe, expect, it } from 'vitest';
import { CEO_DIVISION, CEO_EMOJI, CEO_NICKNAME, DEFAULT_MODEL, HireBody, type RosterAgent } from '@agent-office/shared';
import { CEO_PERSONA } from '../../src/ceo/plan.js';
import { ConflictError, NotFoundError, ValidationError } from '../../src/errors.js';
import { EventBus } from '../../src/events/bus.js';
import { openStore } from '../../src/store/store.js';
import type { Store } from '../../src/store/types.js';
import { Team } from '../../src/team/team.js';

const DIVS = [
  { slug: 'engineering', label: 'Engineering', color: '#111', order: 1 },
  { slug: 'design', label: 'Design', color: '#222', order: 0 },
  { slug: 'sales', label: 'Sales', color: '#333', order: 2 },
];

class FakeRoster {
  agents = new Map<string, RosterAgent>();
  add(slug: string, name: string, division: string, persona = 'v1') {
    this.agents.set(slug, { slug, name, description: '', emoji: 'E', color: 'blue', vibe: null, division, persona });
  }
  setPersona(slug: string, persona: string) {
    const a = this.agents.get(slug);
    if (a) this.agents.set(slug, { ...a, persona });
  }
  get(slug: string) {
    return this.agents.get(slug);
  }
  divs = [...DIVS];
  divisions() {
    return [...this.divs];
  }
}

describe('Team', () => {
  let store: Store;
  let roster: FakeRoster;
  let team: Team;
  let emitted: string[];
  beforeEach(() => {
    store = openStore(':memory:');
    roster = new FakeRoster();
    roster.add('eng-a', 'Eng A', 'engineering', 'v1');
    roster.add('eng-b', 'Eng B', 'engineering');
    roster.add('eng-c', 'Eng C', 'engineering');
    roster.add('des-a', 'Des A', 'design');
    const events = new EventBus();
    emitted = [];
    events.subscribe((e) => emitted.push(e.type));
    team = new Team({ store, roster, events });
  });
  const hire = (slug: string) => team.hire(HireBody.parse({ slug }));
  const queuedTask = (agentId: number, status: 'queued' | 'working' | 'waiting_for_you' | 'waiting_for_plan' | 'done' = 'queued') =>
    store.tasks.insert({
      projectId: store.projects.insert({ name: 'p', folderPath: '/x', brief: '', createdAt: 'now' }).id, agentId, instructions: 'x', status, budgetUsd: 1, costUsd: 0, sessionId: null,
      error: null, createdAt: new Date().toISOString(), startedAt: null, finishedAt: null, nextPrompt: null,
    });

  it('hire defaults nickname and model, desk 0 then 1', () => {
    const a = hire('eng-a');
    expect(a).toMatchObject({ nickname: 'Eng A', model: 'claude-opus-5-5', deskIndex: 0, personaUpdateAvailable: false });
    expect(team.hire(HireBody.parse({ slug: 'eng-b' })).deskIndex).toBe(1);
  });
  it('desks are per division', () => {
    hire('eng-a');
    expect(hire('des-a').deskIndex).toBe(0);
  });
  it('reuses a freed desk', () => {
    const first = hire('eng-a');
    hire('eng-b');
    team.fire(first.id);
    expect(hire('eng-c').deskIndex).toBe(0);
  });
  it('unknown slug -> NotFoundError', () => {
    expect(() => hire('nope')).toThrow(NotFoundError);
  });
  it('snapshots the persona and hash at hire', () => {
    const a = hire('eng-a');
    expect(team.getRow(a.id).personaSnapshot).toBe('v1');
    expect(a.personaHash).toMatch(/^[0-9a-f]{64}$/);
  });
  it('getRow throws NotFoundError for an unknown id', () => {
    expect(() => team.getRow(99)).toThrow(NotFoundError);
  });
  it('flags and accepts persona updates', () => {
    const id = hire('eng-a').id;
    roster.setPersona('eng-a', 'v2\nnew line');
    expect(team.list()[0].personaUpdateAvailable).toBe(true);
    const d = team.personaDiff(id);
    expect(d.patch).toContain('+new line');
    expect(d.latest).toBe('v2\nnew line');
    expect(d.current).toBe('v1');
    team.acceptPersonaUpdate(id);
    expect(team.list()[0].personaUpdateAvailable).toBe(false);
    expect(team.getRow(id).personaSnapshot).toBe('v2\nnew line');
  });
  it('no update flag and a NotFoundError diff when the roster dropped the slug', () => {
    const id = hire('eng-a').id;
    roster.agents.delete('eng-a');
    expect(team.list()[0].personaUpdateAvailable).toBe(false);
    expect(() => team.personaDiff(id)).toThrow(NotFoundError);
    expect(() => team.acceptPersonaUpdate(id)).toThrow(NotFoundError);
  });
  it('departments only for staffed divisions, in division order', () => {
    hire('eng-a');
    hire('des-a');
    const deps = team.departments();
    expect(deps.map((d) => d.division)).toEqual(['design', 'engineering']);
    expect(deps[1].agentIds).toHaveLength(1);
  });
  it('list excludes fired agents', () => {
    const a = hire('eng-a');
    team.fire(a.id);
    expect(team.list()).toEqual([]);
    expect(team.departments()).toEqual([]);
  });
  it('edits nickname, model and instructions', () => {
    const a = hire('eng-a');
    const e = team.edit(a.id, { nickname: 'Zed', model: 'claude-haiku-5-5', extraInstructions: 'be brief' });
    expect(e).toMatchObject({ nickname: 'Zed', model: 'claude-haiku-5-5', extraInstructions: 'be brief' });
  });
  it.each(['queued', 'working', 'waiting_for_you'] as const)('cannot fire with a %s task', (s) => {
    const id = hire('eng-a').id;
    queuedTask(id, s);
    expect(() => team.fire(id)).toThrow(ConflictError);
  });
  it('cannot fire with only a task waiting for the plan: it resumes by itself', () => {
    const id = hire('eng-a').id;
    queuedTask(id, 'waiting_for_plan');
    expect(() => team.fire(id)).toThrow(new ConflictError('Agent has queued or active tasks'));
    expect(store.agents.get(id)?.firedAt).toBeNull();
  });
  it('can fire with only finished tasks', () => {
    const id = hire('eng-a').id;
    queuedTask(id, 'done');
    team.fire(id);
    expect(store.agents.get(id)?.firedAt).not.toBeNull();
  });
  it('emits team.updated on hire, edit, fire and accept', () => {
    const a = hire('eng-a');
    team.edit(a.id, { nickname: 'Q' });
    roster.setPersona('eng-a', 'v3');
    team.acceptPersonaUpdate(a.id);
    team.fire(a.id);
    expect(emitted.filter((t) => t === 'team.updated')).toHaveLength(4);
  });
  it.each([
    ['edit', (id: number) => team.edit(id, { nickname: 'x' })],
    ['acceptPersonaUpdate', (id: number) => team.acceptPersonaUpdate(id)],
    ['fire', (id: number) => team.fire(id)],
  ] as const)('%s on a fired agent -> ConflictError', (_n, f) => {
    const id = hire('eng-a').id;
    team.fire(id);
    roster.setPersona('eng-a', 'v2');
    expect(() => f(id)).toThrow(ConflictError);
    expect(() => f(id)).toThrow('Agent has been fired');
  });
  it('departments include divisions of hired agents missing from the roster', () => {
    const a = hire('eng-a');
    hire('des-a');
    roster.divs = [];
    expect(team.departments()).toEqual([
      { division: 'engineering', label: 'engineering', color: 'blue', order: 0, agentIds: [a.id] },
      { division: 'design', label: 'design', color: 'blue', order: 1, agentIds: [a.id + 1] },
    ]);
  });
  it('missing divisions come after the roster divisions', () => {
    hire('eng-a');
    hire('des-a');
    roster.divs = DIVS.filter((d) => d.slug !== 'engineering');
    expect(team.departments().map((d) => [d.division, d.label])).toEqual([['design', 'Design'], ['engineering', 'engineering']]);
    expect(team.departments()[1].order).toBeGreaterThan(2);
  });

  describe('providers', () => {
    it('hires a Claude agent on Opus by default', () => {
      expect(team.hire(HireBody.parse({ slug: 'eng-a', provider: 'claude' }))).toMatchObject({ provider: 'claude', model: 'claude-opus-5-5' });
    });
    it('hires a ChatGPT agent on the tool default model', () => {
      expect(team.hire(HireBody.parse({ slug: 'eng-a', provider: 'chatgpt' }))).toMatchObject({ provider: 'chatgpt', model: 'default' });
    });
    it('refuses a provider whose engine is not here yet', () => {
      expect(() => team.hire(HireBody.parse({ slug: 'eng-a', provider: 'gemini' }))).toThrow(ValidationError);
      expect(() => team.hire(HireBody.parse({ slug: 'eng-a', provider: 'gemini' }))).toThrow('Gemini agents are coming soon.');
    });
    it('refuses switching an agent to a provider that cannot run yet', () => {
      const a = hire('eng-a');
      expect(() => team.edit(a.id, { provider: 'gemini' })).toThrow('Gemini agents are coming soon.');
    });
    it('refuses a model of another provider', () => {
      const a = hire('eng-a');
      expect(() => team.edit(a.id, { model: 'default' })).toThrow(ValidationError);
      expect(team.edit(a.id, { model: 'claude-haiku-5-5' }).model).toBe('claude-haiku-5-5');
    });
    it('lists an agent with an unknown provider as Claude', () => {
      const a = hire('eng-a');
      store.agents.update(a.id, { provider: 'llama' });
      expect(team.list().find((x) => x.id === a.id)!.provider).toBe('claude');
    });
  });

  describe('custom departments', () => {
    it('creates empty departments with unique slugs and lists them with template', () => {
      const a = team.createDepartment({ label: 'Growth Lab', template: 'marketing', color: '#c65d7b' });
      const b = team.createDepartment({ label: 'Growth Lab', template: 'default' });
      expect(a).toMatchObject({ division: 'growth-lab', label: 'Growth Lab', template: 'marketing', color: '#c65d7b', agentIds: [] });
      expect(b.division).toBe('growth-lab-2');
      expect(team.departments().map((d) => d.division)).toEqual(['growth-lab', 'growth-lab-2']);
    });

    it('hires an agent into a custom department when specified', () => {
      team.createDepartment({ label: 'Growth Lab', template: 'marketing', color: '#c65d7b' });
      const agent = team.hire(HireBody.parse({ slug: 'eng-a', department: 'growth-lab' }));
      expect(agent.division).toBe('growth-lab');
      expect(agent.deskIndex).toBe(0);
      expect(team.departments().find((d) => d.division === 'growth-lab')?.agentIds).toEqual([agent.id]);
    });

    it('edits and removes departments, requiring force when agents are inside', () => {
      team.createDepartment({ label: 'Lab', template: 'default' });
      const edited = team.editDepartment('lab', { label: 'AI Lab', template: 'engineering' });
      expect(edited).toMatchObject({ division: 'lab', label: 'AI Lab', template: 'engineering' });

      const agent = team.hire(HireBody.parse({ slug: 'eng-a', department: 'lab' }));
      expect(() => team.removeDepartment('lab')).toThrow(ConflictError);

      const stopped: number[] = [];
      team.removeDepartment('lab', { force: true, onBeforeFire: (id) => stopped.push(id) });
      expect(stopped).toEqual([agent.id]);
      expect(team.departments().find((d) => d.division === 'lab')).toBeUndefined();
      expect(team.list()).toEqual([]);
    });

    it('reserves the lobby slug and rejects hiring into a nonexistent explicit department', () => {
      const d = team.createDepartment({ label: 'Lobby', template: 'default' });
      expect(d.division).toBe('lobby-2');
      expect(() => team.hire(HireBody.parse({ slug: 'eng-a', department: 'does-not-exist' }))).toThrow(NotFoundError);
    });

    it('hires up to 3 lobby agents, reuses freed seats, and keeps lobby out of departments', () => {
      const a1 = team.hire(HireBody.parse({ slug: 'eng-a', nickname: 'Reception', department: 'lobby' }));
      const a2 = team.hire(HireBody.parse({ slug: 'eng-a', nickname: 'Hiring', department: 'lobby' }));
      const a3 = team.hire(HireBody.parse({ slug: 'eng-a', nickname: 'Board', department: 'lobby' }));
      expect([a1.division, a2.division, a3.division]).toEqual(['lobby', 'lobby', 'lobby']);
      expect([a1.deskIndex, a2.deskIndex, a3.deskIndex]).toEqual([0, 1, 2]);
      expect(team.departments().some((d) => d.division === 'lobby')).toBe(false);
      expect(() => team.editDepartment('lobby', { label: 'Hall' })).toThrow(NotFoundError);
      expect(() => team.removeDepartment('lobby', { force: true })).toThrow(NotFoundError);
      expect(() => team.hire(HireBody.parse({ slug: 'eng-a', nickname: 'Fourth', department: 'lobby' }))).toThrow(ConflictError);

      team.fire(a2.id);
      const a4 = team.hire(HireBody.parse({ slug: 'eng-a', nickname: 'Replacement', department: 'lobby' }));
      expect(a4.division).toBe('lobby');
      expect(a4.deskIndex).toBe(1);
    });
  });
});

describe('the CEO', () => {
  let store: Store;
  let team: Team;
  beforeEach(() => {
    store = openStore(':memory:');
    const roster = new FakeRoster();
    roster.add('eng-a', 'Eng A', 'engineering');
    team = new Team({ store, roster, events: new EventBus() });
  });
  const ceoRows = () => store.agents.list({ includeFired: true }).filter((a) => a.division === CEO_DIVISION);

  it('is created once, as a Claude agent with the built-in persona', () => {
    const ceo = team.ensureCeo();
    team.ensureCeo();
    expect(ceoRows()).toHaveLength(1);
    expect(ceo).toMatchObject({
      rosterSlug: '_ceo', division: CEO_DIVISION, nickname: CEO_NICKNAME, emoji: CEO_EMOJI, provider: 'claude', model: DEFAULT_MODEL,
      personaSnapshot: CEO_PERSONA, firedAt: null, extraInstructions: '',
    });
    expect(team.ceo().id).toBe(ceo.id);
    expect(team.list().find((a) => a.id === ceo.id)?.personaUpdateAvailable).toBe(false);
  });

  it('keeps the owner\'s changes and takes the newest built-in persona on start', () => {
    const ceo = team.ensureCeo();
    team.edit(ceo.id, { nickname: 'Boss', provider: 'chatgpt', extraInstructions: 'Be brief.' });
    store.agents.update(ceo.id, { personaSnapshot: 'old persona', personaHash: 'old' });
    const again = team.ensureCeo();
    expect(again).toMatchObject({ id: ceo.id, nickname: 'Boss', provider: 'chatgpt', extraInstructions: 'Be brief.', personaSnapshot: CEO_PERSONA });
  });

  it('never shows as a department', () => {
    team.ensureCeo();
    expect(team.departments().map((d) => d.division)).not.toContain(CEO_DIVISION);
    expect(() => team.editDepartment(CEO_DIVISION, { label: 'X' })).toThrow(NotFoundError);
  });

  it("can't be fired, even by removing its department", () => {
    const ceo = team.ensureCeo();
    expect(() => team.fire(ceo.id)).toThrow(new ConflictError("The CEO can't be fired."));
    expect(() => team.removeDepartment(CEO_DIVISION, { force: true })).toThrow(NotFoundError);
    expect(store.agents.get(ceo.id)!.firedAt).toBeNull();
  });

  it('takes nobody else on its floor', () => {
    team.ensureCeo();
    expect(() => team.hire(HireBody.parse({ slug: 'eng-a', department: CEO_DIVISION }))).toThrow(NotFoundError);
  });
});
