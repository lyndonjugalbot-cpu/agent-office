# Agent Office

A personal 3D office in the browser, staffed with AI agents you hire from the open-source
[agency-agents](https://github.com/msitarzewski/agency-agents) roster (MIT). Agents work on real
project folders on your own Mac through the [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview):
they read and write files, run commands and search the web, and ask you before doing anything
risky.

**Status:** design. See [`docs/superpowers/specs/`](docs/superpowers/specs/) for the current spec.

## Planned stages

1. **Engine + basic office**: hire agents, create projects, give one agent a task, watch it live in a simple 3D office, approve risky steps in the browser.
2. **Collaboration**: pipelines that hand work between departments.
3. **Phone**: private access over Tailscale, passcode, installable app, push notifications for approvals.
4. **Polish**: art, animation, cost tracking, saved pipeline templates.
