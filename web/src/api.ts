import type {
  Approval, ApprovalDecisionBody, Automation, AutomationRun, ClaudeStatus, GitHubStatus, PostReviewBody, PullReview, PullView, CreateAutomationBody, CreateDepartmentBody, CreateProjectBody, CreateTaskBody, Department, EditAgentBody, EditAutomationBody, EditDepartmentBody, EditProjectBody, HireBody, HiredAgent,
  CreateJobBody, Job, JobStep, Project, Provider, ProviderStatus, RosterAgent, RosterCard, RosterStatus, SettingsPutBody, SettingsView, StateSnapshot, Task, TaskEvent,
} from '@agent-office/shared';

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const write = method !== 'GET';
  const res = await fetch(path, {
    method,
    // The server answers 415 to a write without a JSON content type, so every write sends a body ({} when empty).
    ...(write ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) } : {}),
  });
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const message = (data as { error?: unknown } | null)?.error;
    throw new ApiError(res.status, typeof message === 'string' ? message : `Request failed (${res.status})`);
  }
  return data as T;
}

const qs = (params: Record<string, string | number | boolean | undefined>): string => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};

const get = <T>(path: string) => request<T>('GET', path);
const post = <T>(path: string, body?: unknown) => request<T>('POST', path, body);

export const api = {
  state: () => get<StateSnapshot>('/api/state'),
  roster: (q?: string, division?: string) => get<RosterCard[]>(`/api/roster${qs({ q, division })}`),
  rosterAgent: (slug: string) => get<RosterAgent>(`/api/roster/${encodeURIComponent(slug)}`),
  checkClaude: () => post<ClaudeStatus>('/api/claude/status'),
  checkProvider: (p: Provider) => post<ProviderStatus>(`/api/providers/${p}/status`),
  loginProvider: (p: Provider) => post<ProviderStatus>(`/api/providers/${p}/login`),
  logoutProvider: (p: Provider) => post<ProviderStatus>(`/api/providers/${p}/logout`),
  updateRoster: () => post<RosterStatus>('/api/roster/update'),
  hire: (b: HireBody) => post<HiredAgent>('/api/team', b),
  editAgent: (id: number, b: EditAgentBody) => request<HiredAgent>('PATCH', `/api/team/${id}`, b),
  fire: (id: number) => request<void>('DELETE', `/api/team/${id}`),
  createDepartment: (b: CreateDepartmentBody) => post<Department>('/api/departments', b),
  editDepartment: (slug: string, b: EditDepartmentBody) => request<Department>('PATCH', `/api/departments/${encodeURIComponent(slug)}`, b),
  removeDepartment: (slug: string, force = false) =>
    request<void>('DELETE', `/api/departments/${encodeURIComponent(slug)}${force ? '?force=1' : ''}`),
  personaDiff: (id: number) => get<{ current: string; latest: string; patch: string }>(`/api/team/${id}/persona-diff`),
  acceptPersona: (id: number) => post<HiredAgent>(`/api/team/${id}/persona-update`),
  dirs: (path?: string) =>
    get<{ path: string; parent: string | null; dirs: string[]; shortcuts: string[] }>(`/api/fs/dirs${qs({ path })}`),
  createProject: (b: CreateProjectBody) => post<Project>('/api/projects', b),
  editProject: (id: number, b: EditProjectBody) => request<Project>('PATCH', `/api/projects/${id}`, b),
  gitInit: (id: number) => post<Project>(`/api/projects/${id}/git-init`),
  /** `automated`: only automation runs (true) or only the owner's own tasks (false). */
  tasks: (q: { projectId?: number; agentId?: number; automated?: boolean }) => get<Task[]>(`/api/tasks${qs(q)}`),
  task: (id: number, beforeSeq?: number) =>
    get<{ task: Task; events: TaskEvent[]; approvals: Approval[] }>(`/api/tasks/${id}${qs({ beforeSeq })}`),
  createTask: (b: CreateTaskBody) => post<Task>('/api/tasks', b),
  reply: (id: number, text: string) => post<Task>(`/api/tasks/${id}/reply`, { text }),
  stop: (id: number) => post<Task>(`/api/tasks/${id}/stop`),
  resume: (id: number) => post<Task>(`/api/tasks/${id}/resume`, {}),
  decide: (id: number, b: ApprovalDecisionBody) => post<Approval>(`/api/approvals/${id}`, b),
  automations: () => get<Automation[]>('/api/automations'),
  createAutomation: (b: CreateAutomationBody) => post<Automation>('/api/automations', b),
  editAutomation: (id: number, b: EditAutomationBody) => request<Automation>('PATCH', `/api/automations/${id}`, b),
  deleteAutomation: (id: number) => request<void>('DELETE', `/api/automations/${id}`),
  runAutomation: (id: number) => post<AutomationRun>(`/api/automations/${id}/run`),
  /** Newest first; older ones with `beforeId`. */
  automationRuns: (id: number, beforeId?: number) => get<AutomationRun[]>(`/api/automations/${id}/runs${qs({ beforeId })}`),
  /** The pull requests a review automation knows, newest first. */
  pulls: (id: number) => get<PullView[]>(`/api/automations/${id}/pulls`),
  pullReview: (id: number, pullId: number) => get<PullReview>(`/api/automations/${id}/pulls/${pullId}`),
  /** Starts a review of it, whatever its state is. */
  reviewPull: (id: number, pullId: number) => post<AutomationRun>(`/api/automations/${id}/pulls/${pullId}/review`),
  pullSeen: (id: number, pullId: number) => post<void>(`/api/automations/${id}/pulls/${pullId}/seen`),
  postReview: (id: number, pullId: number, b: PostReviewBody) => post<PullReview>(`/api/automations/${id}/pulls/${pullId}/post`, b),
  githubStatus: () => post<GitHubStatus>('/api/github/status'),
  githubSignIn: () => post<GitHubStatus>('/api/github/sign-in'),
  githubCancel: () => post<GitHubStatus>('/api/github/sign-in/cancel'),
  projectRepo: (id: number) => get<{ repo: string | null; problem: string | null }>(`/api/projects/${id}/repo`),
  /** The CEO's jobs, newest first; older ones with `beforeId`. */
  jobs: (beforeId?: number) => get<Job[]>(`/api/jobs${qs({ beforeId })}`),
  job: (id: number) => get<Job>(`/api/jobs/${id}`),
  createJob: (b: CreateJobBody) => post<Job>('/api/jobs', b),
  replyToCeo: (id: number, text: string) => post<Job>(`/api/jobs/${id}/reply`, { text }),
  approveJob: (id: number, steps: JobStep[]) => post<Job>(`/api/jobs/${id}/approve`, { steps }),
  /** Starts the next step; `steps` replaces the ones not yet started. */
  continueJob: (id: number, steps?: JobStep[]) => post<Job>(`/api/jobs/${id}/continue`, steps === undefined ? {} : { steps }),
  editJobSteps: (id: number, steps: JobStep[]) => request<Job>('PATCH', `/api/jobs/${id}`, { steps }),
  endJob: (id: number) => post<Job>(`/api/jobs/${id}/end`),
  settings: () => get<SettingsView>('/api/settings'),
  putSettings: (b: SettingsPutBody) => request<SettingsView>('PUT', '/api/settings', b),
};
