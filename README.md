# Agent Office

A personal isometric 3D office building in the browser (built with three.js and React Three Fiber, with one floor per department: click a floor to go in, and turn the view with Q and E). The building stands on a street corner at dusk, with lit windows, glowing floor bands, and cars and people passing by. It is staffed with AI agents you hire from the open-source
[agency-agents](https://github.com/msitarzewski/agency-agents) roster (MIT). Agents work on real
project folders on your own Mac through the [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview):
they read and write files, run commands and search the web, and ask you before doing anything
risky.

**Status:** Stage 1 (engine + basic office) is built. The real Claude engine stays locked until the
SDK permission behaviour is verified with `pnpm spike` (see the "Unlock conditions" in
[`docs/superpowers/spikes/2026-11-30-sdk-permissions.md`](docs/superpowers/spikes/2026-11-30-sdk-permissions.md)).
Until then the app runs, but agents cannot do real work.

## Requirements

- Node 22 or newer
- [pnpm](https://pnpm.io/)
- A Claude Pro, Max or Ultra subscription

## Run it

```sh
pnpm install
```

Set up the real engine once, before you start the app:

1. Sign in with `pnpm claude-login`.
2. Run `pnpm spike` and `pnpm test:smoke`, and record their findings as the "Unlock conditions" in
   [`docs/superpowers/spikes/2026-11-30-sdk-permissions.md`](docs/superpowers/spikes/2026-11-30-sdk-permissions.md)
   describe. That unlocks the real engine.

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

## Stages

1. **Engine + basic office** (built): hire agents, create projects, give one agent a task, watch it live in an isometric 3D office, approve risky steps in the browser.
2. **Collaboration**: pipelines that hand work between departments.
3. **Phone**: private access over Tailscale, passcode, installable app, push notifications for approvals.
4. **Polish**: art, animation, cost tracking, saved pipeline templates.

## Credits

Agent roster from [agency-agents](https://github.com/msitarzewski/agency-agents) by
msitarzewski, MIT licensed.

3D models by Kenney ([kenney.nl](https://kenney.nl)), CC0: Furniture Kit, Mini Characters, Car Kit, City Kit (Roads), Nature Kit.

The building, street props, window pictures, trees and cars are made for this project by the Blender scripts in `art/blender/` (`pnpm art`, Blender 5.3): the trees by `trees.py` and the cars by `cars.py`.
