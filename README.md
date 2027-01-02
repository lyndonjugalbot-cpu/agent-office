# Agent Office

A personal isometric 3D office building in the browser (built with three.js and React Three Fiber, with one floor per department: click a floor to go in, and turn the view with Q and E). The building stands on a street corner at dusk, with lit windows, glowing floor bands, and cars and people passing by. It is staffed with AI agents you hire from the open-source
[agency-agents](https://github.com/msitarzewski/agency-agents) roster (MIT). Agents work on real
project folders on your own Mac through the [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview):
they read and write files, run commands and search the web, and ask you before doing anything
risky.

**Status:** Stage 1 (engine + 3D office) is built, and the real Claude engine is unlocked: the SDK
permission spike was conclusive on 2026-12-13 and `pnpm test:smoke` passed all unlock conditions on 2026-12-19
(see [`docs/superpowers/spikes/2026-11-30-sdk-permissions.md`](docs/superpowers/spikes/2026-11-30-sdk-permissions.md)).

## Requirements

- Node 22 or newer
- [pnpm](https://pnpm.io/)
- A Claude Pro, Max or Ultra subscription

## Run it

```sh
pnpm install
```

Sign in once, before you start the app:

1. Sign in with `pnpm claude-login`.

(The real engine is already unlocked: the spike was run and recorded on 2026-12-13;
see [`docs/superpowers/spikes/2026-11-30-sdk-permissions.md`](docs/superpowers/spikes/2026-11-30-sdk-permissions.md).)

Start the app:

```sh
pnpm start
```

It builds the web client and starts the server, which listens on this machine only and keeps running in the
foreground. Open <http://localhost:7420>.

For development, `pnpm dev` runs the server and the Vite dev server together; open
<http://localhost:7421>.

## Tests

| Command | What it runs |
| --- | --- |
| `pnpm typecheck` | TypeScript checks for every package |
| `pnpm test` | Unit and integration tests (no network, no Claude sign-in) |
| `pnpm test:e2e` | Browser tests with a fake engine in a throwaway home. Stop the real app first: it uses port 7420 and fails if that is taken |
| `pnpm test:smoke` | Opt-in. One real run on your Claude subscription, after `pnpm claude-login`. It uses a little of your plan |

The browser tests run Chromium on the GPU, with Metal, on macOS. On other systems Chromium falls back to software GL, where the 3D street draws so slowly that the camera tests can time out.

## Runs on your Claude subscription

- Agent Office runs on your own Claude subscription through Claude Code's own sign-in, and never bills the API.
- It's for your own use on your own machine. Don't host it for other people (see [Anthropic's usage policy](https://code.claude.com/docs/en/legal-and-compliance)).
- Agents share your plan's limits with your own Claude Code use.
- Keep extra usage turned off in your Claude account settings.
- At the limit, work waits for the reset.

`pnpm claude-logout` signs the app's Claude folder out. The sign-in lives in `~/.agent-office/claude`, separate from your own Claude Code. On macOS the credential itself is kept in the Keychain, tied to that folder.

## Where your data lives

Everything is stored in `~/.agent-office` (database, settings, the cloned roster, and the app's Claude sign-in
folder, `~/.agent-office/claude`). Set `AGENT_OFFICE_HOME` to keep it under another folder instead.

## How approvals work

Agents work freely inside their project folder. Risky actions (anything outside the project folder,
deletions, installs, publishing such as `git push`, `npm publish` or `gh` changes, `sudo` or commands
that can't be checked automatically, and any tool without a rule of its own) are held as an
approval: the task shows "waiting for you" until you press
Approve or Deny in the browser. A Deny can carry a note that goes back to the agent. Some places,
such as the app's own data folder and your Claude settings, are always off limits. The full rules
table is in section 8 of the
[Stage 1 spec](docs/superpowers/specs/2026-11-30-agent-office-stage-1-design.md).

## The CEO and jobs

The CEO works on the top floor of the building. Give it a job, such as "build a contact page", and it plans who on your
team does what.

- **Click the CEO**, or **CEO** in the top bar, pick a project and describe the job. The CEO reads the project and your
  team, then shows you a plan: which agents, in what order, with what instructions. It may ask you a question first.
- **Nothing starts until you approve the plan.** You can change any step before you approve it, or ask the CEO for changes.
- **The steps run one after another** in the project. Each agent gets the job, its own instructions and the earlier
  agents' final messages, and sees the files they changed.
- **A job pauses** after a step marked **Check with me**, and when a step fails, an agent says it can't go on, or an
  agent has left the team. You can then retry the step, change the next steps, carry on or end the job.
- **The CEO only reads and plans.** It can't change files, run commands, start agents or approve risky steps, and it
  can't be fired. Planning uses a little of your plan, as any agent's work does.
- **One job runs in a project at a time.** Others wait their turn.

An automation can have up to six steps in one project too. They run the same way, each time it starts.

## Automations

An automation gives an agent the same task on a schedule (every few hours, every day, on weekdays or once a week),
when files arrive in a folder, or when a pull request is opened on GitHub.
Create one on the **Automations** screen, where you also see every run and its result. The ready-made **daily project
report**, **Summarize files I drop in** and **Review my pull requests** are good first ones.

- **They run on your computer**, so it has to be on and awake, with Agent Office open. In the desktop app, closing the
  window leaves it running in the menu bar or tray. **Settings → Background** has that switch and one to start the app
  when you log in. The app keeps the computer awake during a run, but closing a laptop's lid usually still puts it to sleep.
- **A missed run starts once** when the computer is back, however many times were missed. A run that is due while the
  last one is still going is skipped.
- **Risky steps still ask you.** If you don't answer within 15 minutes, the step is declined, and so is any later one in
  that run. The agent carries on without them.
- **A run that a restart or sleep interrupts** resumes by itself once.
- **Every run counts against your plan's limits.** Each run stops after 60 steps, and Continue picks it up from there.

### When files arrive

Choose **When files arrive** and name a folder inside the project, such as `Inbox`. The app makes the folder if it isn't
there, looks at it every 30 seconds, and starts a run once the new files have stopped changing.

- **One run takes all the new files**, up to 50 at a time. Files that arrive during a run go into the next one.
- **Only a new name counts.** Files already there when you save or switch on the automation are left alone, and so is a
  file you change or replace under the same name. **Run now** takes everything in the folder, old or new.
- **Ignored:** empty files, hidden files, unfinished downloads and anything inside subfolders.
- **Save results outside the watched folder**, or they start the next run. After five runs in a row that started from
  files which appeared during a run, the automation switches itself off and says why.
- **These runs have no internet access unless you allow it**, because a file from someone else can contain hidden
  instructions. On macOS, Claude agents can still use commands in these runs, with the network blocked. On Windows they
  get no commands at all, because the block hasn't been tested there. For ChatGPT agents, the app turns off the
  tools you added to Codex, such as MCP servers and connected apps.

### When a pull request is opened

Choose **When a pull request is opened**, for a project whose folder is a clone of a repo on github.com. A Claude agent
reviews each new pull request, and the review waits for you under **See pull requests**. You can change its text, reply
to the agent, and then press **Post to GitHub**, or leave it. Nothing is posted without you.

- **You need a GitHub account.** **Settings → GitHub** has the sign-in. The desktop app brings GitHub's own tool, `gh`,
  for this; when you run from source, the one on your computer is used. Only the app uses the sign-in, never an agent.
- **Yours, or everyone's.** With everyone's, a pull request from someone outside the repo's team waits for you to press
  **Review**.
- **The app looks about once a minute**, and catches up after it was closed. Pull requests that were open before you
  made the automation are left alone; **Run now** takes those too. Drafts wait until they are ready. One that was merged
  or closed before its review started is skipped, and you can still have it reviewed.
- **The agent can only read.** It gets the changes and a temporary copy of the code. It can't change files, run
  commands, go online or reach your GitHub account, because a pull request can contain hidden instructions. ChatGPT
  agents can't be limited that way yet, so only Claude agents can review.
- **New commits after a review** are marked, and **Review again** covers the newest version.

Automations start by themselves only in the desktop app. `pnpm start` and `pnpm dev` leave that off, so development
doesn't use your plan; start the server with `AGENT_OFFICE_AUTOMATIONS=1` to turn it on. **Run now** works everywhere.

## Stages

1. **Engine + basic office** (built): hire agents, create projects, give one agent a task, watch it live in an isometric 3D office, approve risky steps in the browser.
2. **Automations and collaboration**: automations that start on a schedule, when files arrive or when a pull request is opened (built), the CEO and jobs that hand work between departments (built), then starting from other events such as an issue or an email.
3. **Phone**: private access over Tailscale, passcode, installable app, push notifications for approvals.
4. **Polish**: art, animation, usage per task, saved pipeline templates.

## Credits

Agent roster from [agency-agents](https://github.com/msitarzewski/agency-agents) by
msitarzewski, MIT licensed.

3D models by Kenney ([kenney.nl](https://kenney.nl)), CC0: Furniture Kit, Mini Characters, Car Kit, City Kit (Roads), Nature Kit.

The building, street props, window pictures, trees and cars are made for this project by the Blender scripts in `art/blender/` (`pnpm art`, Blender 5.3): the trees by `trees.py` and the cars by `cars.py`.
