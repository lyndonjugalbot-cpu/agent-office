import Database from 'better-sqlite3';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Approval, TaskEvent, TaskEventKind } from '@agent-office/shared';
import { ConflictError, NotFoundError } from '../errors.js';
import type { AgentRow, DepartmentRow, ProjectRow, Store, TaskRow } from './types.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = existsSync(join(HERE, 'migrations')) ? join(HERE, 'migrations') : join(HERE, '..', '..', 'migrations');

type Db = Database.Database;
type Rec = Record<string, unknown>;

const snake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const camel = (k: string) => k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

function migrate(db: Db): void {
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d+_.*\.sql$/.test(f))
    .sort();
  let version = db.pragma('user_version', { simple: true }) as number;
  for (const f of files) {
    const n = parseInt(f, 10);
    if (n <= version) continue;
    const sql = readFileSync(join(MIGRATIONS_DIR, f), 'utf8');
    db.transaction(() => {
      db.exec(sql);
      db.pragma(`user_version = ${n}`);
    })();
    version = n;
  }
}

/** Generic CRUD helper for a table whose columns are the snake_case form of `cols`. */
function table<Row extends { id: number }>(
  db: Db,
  name: string,
  /** What a row is called in the owner's words, for "… not found". */
  label: string,
  cols: string[],
  fromDb: (r: Rec) => Row = (r) => r as unknown as Row,
  toDb: (r: Rec) => Rec = (r) => r,
) {
  const read = (r: Rec | undefined): Row | undefined => {
    if (!r) return undefined;
    const o: Rec = {};
    for (const [k, v] of Object.entries(r)) o[camel(k)] = v;
    return fromDb(o);
  };
  const get = (id: number) => read(db.prepare(`SELECT * FROM ${name} WHERE id = ?`).get(id) as Rec | undefined);
  const prep = (data: Rec) => {
    const d = toDb(data);
    const keys = cols.filter((c) => d[c] !== undefined);
    return { keys, values: keys.map((k) => d[k] as never) };
  };
  return {
    read,
    get,
    insert(data: Rec): Row {
      const { keys, values } = prep(data);
      const res = db
        .prepare(`INSERT INTO ${name} (${keys.map(snake).join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
        .run(...values);
      return get(Number(res.lastInsertRowid))!;
    },
    update(id: number, patch: Rec): Row {
      if (!get(id)) throw new NotFoundError(`${label} not found`);
      const { keys, values } = prep(patch);
      if (keys.length) db.prepare(`UPDATE ${name} SET ${keys.map((k) => `${snake(k)} = ?`).join(',')} WHERE id = ?`).run(...values, id);
      return get(id)!;
    },
  };
}

export function openStore(file: string): Store {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);

  const agentT = table<AgentRow>(db, 'hired_agents', 'Agent', [
    'rosterSlug', 'division', 'nickname', 'emoji', 'color', 'provider', 'model', 'personaSnapshot', 'personaHash',
    'extraInstructions', 'deskIndex', 'hiredAt', 'firedAt',
  ]);
  const projectT = table<ProjectRow>(db, 'projects', 'Project', ['name', 'folderPath', 'brief', 'createdAt']);
  const taskT = table<TaskRow>(db, 'tasks', 'Task', [
    'projectId', 'agentId', 'instructions', 'status', 'budgetUsd', 'costUsd', 'sessionId', 'error',
    'createdAt', 'startedAt', 'finishedAt', 'nextPrompt', 'sessionCostUsd', 'sessionProvider', 'runProvider',
  ]);
  const approvalT = table<Approval>(
    db,
    'approvals',
    'Approval',
    ['taskId', 'toolName', 'inputJson', 'summary', 'rule', 'status', 'note', 'createdAt', 'resolvedAt'],
    (r) => {
      const { inputJson, ...rest } = r;
      return { ...rest, input: JSON.parse(inputJson as string) } as unknown as Approval;
    },
    (r) => {
      const { input, ...rest } = r;
      return input === undefined ? rest : { ...rest, inputJson: JSON.stringify(input) };
    },
  );
  const readEvent = (r: Rec): TaskEvent => ({
    id: r.id as number,
    taskId: r.task_id as number,
    seq: r.seq as number,
    at: r.at as string,
    kind: r.kind as TaskEventKind,
    summary: r.summary as string,
    detail: r.detail_json == null ? null : JSON.parse(r.detail_json as string),
  });

  const listWhere = <R>(tbl: { read: (r: Rec | undefined) => R | undefined }, from: string, conds: string[], args: unknown[], tail = ''): R[] => {
    const where = conds.length ? ` WHERE ${conds.join(' AND ')}` : '';
    return (db.prepare(`SELECT * FROM ${from}${where} ${tail}`).all(...(args as never[])) as Rec[]).map((r) => tbl.read(r)!);
  };

  const readDept = (r: Rec | undefined): DepartmentRow | undefined =>
    !r ? undefined : {
      slug: r.slug as string,
      label: r.label as string,
      color: r.color as string,
      template: r.template as string,
      sortOrder: r.sort_order as number,
      createdAt: r.created_at as string,
    };

  const store: Store = {
    settings: {
      get: (key) => (db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined)?.value ?? null,
      set: (key, value) => {
        db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
      },
    },
    agents: {
      insert: (a) => agentT.insert(a),
      update: (id, p) => agentT.update(id, p),
      get: (id) => agentT.get(id),
      list: (o) => listWhere(agentT, 'hired_agents', o?.includeFired ? [] : ['fired_at IS NULL'], [], 'ORDER BY id'),
    },
    projects: {
      insert: (p) => projectT.insert(p),
      update: (id, p) => projectT.update(id, p),
      get: (id) => projectT.get(id),
      list: () => listWhere(projectT, 'projects', [], [], 'ORDER BY id'),
    },
    tasks: {
      insert: (t) => taskT.insert(t),
      update: (id, p) => taskT.update(id, p),
      get: (id) => taskT.get(id),
      list: (o = {}) => {
        const conds: string[] = [];
        const args: unknown[] = [];
        if (o.projectId !== undefined) { conds.push('project_id = ?'); args.push(o.projectId); }
        if (o.agentId !== undefined) { conds.push('agent_id = ?'); args.push(o.agentId); }
        if (o.statuses) {
          if (!o.statuses.length) return [];
          conds.push(`status IN (${o.statuses.map(() => '?').join(',')})`);
          args.push(...o.statuses);
        }
        // With a limit, the newest n tasks, still returned in ascending id order (as events.list).
        if (o.limit === undefined) return listWhere(taskT, 'tasks', conds, args, 'ORDER BY id');
        args.push(o.limit);
        return listWhere(taskT, 'tasks', conds, args, 'ORDER BY id DESC LIMIT ?').reverse();
      },
    },
    events: {
      append: (taskId, kind, summary, detail, at) => {
        const when = at ?? new Date().toISOString();
        const json = detail === undefined ? null : JSON.stringify(detail);
        return db.transaction(() => {
          const seq = ((db.prepare('SELECT COALESCE(MAX(seq), 0) AS m FROM task_events WHERE task_id = ?').get(taskId) as { m: number }).m) + 1;
          const res = db
            .prepare('INSERT INTO task_events (task_id, seq, at, kind, summary, detail_json) VALUES (?,?,?,?,?,?)')
            .run(taskId, seq, when, kind, summary, json);
          return readEvent(db.prepare('SELECT * FROM task_events WHERE id = ?').get(Number(res.lastInsertRowid)) as Rec);
        })();
      },
      list: (taskId, o = {}) => {
        const args: unknown[] = [taskId];
        let sql = 'SELECT * FROM task_events WHERE task_id = ?';
        if (o.beforeSeq !== undefined) { sql += ' AND seq < ?'; args.push(o.beforeSeq); }
        sql += ' ORDER BY seq DESC';
        if (o.limit !== undefined) { sql += ' LIMIT ?'; args.push(o.limit); }
        return (db.prepare(sql).all(...(args as never[])) as Rec[]).map(readEvent).reverse();
      },
      sumFinishedCostSince: (iso) =>
        (
          db
            .prepare("SELECT COALESCE(SUM(json_extract(detail_json, '$.costUsd')), 0) AS s FROM task_events WHERE kind = 'finished' AND at >= ?")
            .get(iso) as { s: number }
        ).s,
    },
    approvals: {
      insert: (a) => approvalT.insert(a),
      get: (id) => approvalT.get(id),
      resolve: (id, status, note, at) => {
        if (!approvalT.get(id)) throw new NotFoundError('Approval not found');
        const res = db.prepare("UPDATE approvals SET status = ?, note = ?, resolved_at = ? WHERE id = ? AND status = 'pending'").run(status, note, at, id);
        if (res.changes === 0) throw new ConflictError('Approval already resolved');
        return approvalT.get(id)!;
      },
      list: (o = {}) => {
        const conds: string[] = [];
        const args: unknown[] = [];
        if (o.status) { conds.push('status = ?'); args.push(o.status); }
        if (o.taskId !== undefined) { conds.push('task_id = ?'); args.push(o.taskId); }
        return listWhere(approvalT, 'approvals', conds, args, 'ORDER BY id');
      },
      cancelPending: (at, taskId) =>
        db.transaction(() => {
          const pend = store.approvals.list({ status: 'pending', ...(taskId !== undefined ? { taskId } : {}) });
          for (const a of pend) db.prepare("UPDATE approvals SET status = 'cancelled', resolved_at = ? WHERE id = ?").run(at, a.id);
          return pend.map((a) => approvalT.get(a.id)!);
        })(),
    },
    departments: {
      insert: (d) => {
        db.prepare('INSERT INTO departments (slug, label, color, template, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
          d.slug, d.label, d.color, d.template, d.sortOrder, d.createdAt,
        );
        return readDept(db.prepare('SELECT * FROM departments WHERE slug = ?').get(d.slug) as Rec | undefined)!;
      },
      get: (slug) => readDept(db.prepare('SELECT * FROM departments WHERE slug = ?').get(slug) as Rec | undefined),
      update: (slug, patch) => {
        if (!store.departments.get(slug)) throw new NotFoundError('Department not found');
        const cols: Array<[keyof Omit<DepartmentRow, 'slug' | 'createdAt'>, string]> = [
          ['label', 'label'], ['color', 'color'], ['template', 'template'], ['sortOrder', 'sort_order'],
        ];
        const sets: string[] = [];
        const vals: unknown[] = [];
        for (const [k, col] of cols) {
          if (patch[k] !== undefined) { sets.push(`${col} = ?`); vals.push(patch[k]); }
        }
        if (sets.length) db.prepare(`UPDATE departments SET ${sets.join(', ')} WHERE slug = ?`).run(...vals, slug);
        return store.departments.get(slug)!;
      },
      list: () =>
        (db.prepare('SELECT * FROM departments ORDER BY sort_order, slug').all() as Rec[]).map((r) => readDept(r)!),
      remove: (slug) => {
        db.prepare('DELETE FROM departments WHERE slug = ?').run(slug);
      },
    },
    close: () => db.close(),
  };
  return store;
}
