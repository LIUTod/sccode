# sccode command line

English · [简体中文](README.zh.md) · [Desktop app](../README.md)

The edition for the terminal. Needs Node.js 22.19 or later.

```bash
npm install -g scream-code
scream                 # terminal UI
scream -C              # continue the last session in this folder
scream -p "fix lint"   # run one prompt without the UI
```

The first start opens the model setup (`/config`); switch models any time with `/model`. Editing files or running commands asks for your approval first. Work handed to the background goes on after you close the terminal; run `/service` once to have it start again after a reboot.

<details>
<summary><b>All slash commands</b> (type <code>/</code> to browse them too)</summary>

| Command | Description |
|---------|-------------|
| **Modes & execution** | |
| `/auto` | Toggle auto permission mode |
| `/yes` (`/yolo`) | Toggle auto-approve mode |
| `/ask` | Toggle read-only Q&A mode |
| `/bot` | Unattended mode: reversible actions run, irreversible ones are refused and land in "waiting for you" |
| `/goal [objective]` (`/goaloff`) | View/manage auto goals (goal-driven loop) |
| `/wolfpack` (`/wp`) | Toggle wolfpack mode: auto-approve + batch concurrency |
| `/rlm` | RLM mode: persistent Python workspace; `rlm()` spawns real recursive sub-agents |
| `/rlm-max-depth [N]` | Show or set the RLM recursion depth limit (0 = unlimited, the default) |
| `/script` | Script mode: run JavaScript in a sandbox that batches tool calls (on by default) |
| `/plan` | Toggle plan mode |
| `/fusionplan` (`/fp`) | Fusion plan mode (multi-agent parallel planning) |
| `/btw` | Ask a quick question without interrupting the conversation |
| `/eval` | Run end-to-end tests (agent health check) |
| **Resident & background** | |
| `/service` | Resident service: on/off, status, keep awake, daily token limit |
| `/jobs` (`/cron`) | Background jobs, this session's reminders, waiting for you: list, create, pause, delete, turn on the weekly self-review |
| `/tasks` (`/task`) | Browse background commands and sub-agents running in this session |
| `/line` | Feishu & WeChat channels: setup wizard |
| **Session** | |
| `/new` (`/clear`) | Start a new session in this workspace |
| `/sessions` (`/resume`) | Browse and restore sessions |
| `/compact` | Compact conversation context |
| `/fork` | Copy the session into a new branch |
| `/title` (`/rename`) | Set or show the session title |
| `/revoke [N]` | Undo the last N conversation rounds |
| `/export-md` (`/export`) | Export the session as Markdown |
| `/export-debug-zip` | Export the session as a debug ZIP |
| `/status` | Show session and runtime status |
| `/usage` | Show token usage and context window |
| `/budget` | Set a token limit for this session |
| **Memory & knowledge** | |
| `/memory` (`/memo`, `/mem`) `[query]` | Browse, search, inject memory memos; `/memory history` shows the change history |
| `/knowledge` (`/know`) `[query]` | Manage the local knowledge base (ingest / search / delete / stats) |
| **Models & configuration** | |
| `/model [alias]` | Switch model |
| `/config` (`/login`) | Configure model services: quick pick, custom DIY setup, or image generation (`/config image`) |
| `/logout` (`/disconnect`) | Remove configured models |
| `/language` (`/lang`) | Switch interface language |
| `/theme` | Set the terminal UI theme |
| `/permission` | Select permission mode |
| `/grants` | Review and revoke session approvals |
| `/editor` | Set external editor |
| `/settings` | Open UI settings |
| `/like` | Set your preferences (nickname, tone, more) |
| `/init` | Analyze the codebase and generate AGENTS.md |
| `/update` | Update to the latest version |
| `/version` | Show version info |
| **Extensions** | |
| `/plugin` (`/skills`, `/plugins`) | Skill center: activate, install, uninstall; Change history at the bottom |
| `/extension` | Code extensions: activate or deactivate a plugin entry point |
| `/make-skill` | Distill this session's approach into a skill |
| `/mcp` | Manage MCP servers (install / disable / uninstall) |
| **Interface & tools** | |
| `/search` | Search the conversation (same as `Ctrl+Shift+F`), Esc to close |
| `/trace` | View the session working trajectory |
| `/sidebar` (`/sb`) | Open/close the session status (`Ctrl+X`) |
| `/hl` (`/highlight`) | Toggle the faint band behind user messages (on by default) |
| `/blockrows` (`/rows`) | Adjust activity block rows (collapsed height / changed lines per edit / tool-result rows / reasoning rows) |
| `/codebg` (`/codeblock`) | Toggle the background behind code blocks |
| `/mermaid` (`/diagram`) | How mermaid blocks render: box-drawing frames / ASCII frames / source |
| `/snaptimer` (`/timer`) | Toggle the per-turn elapsed timer |
| `/copy` (`/yank`) | Copy the last reply to the clipboard |
| `/help` (`/h`, `/?`) | Show commands and shortcuts |
| `/hotkeys` (`/keys`) | Keyboard shortcut reference |
| `/exit` (`/quit`, `/q`) | Exit |

Skills work as commands too: `/skill:<name>`. For example, after image setup, `/image` or just ask for a picture.

</details>

## Documentation

[Background service](docs/host.md) · [Feishu / WeChat](docs/line.md) · [Configuration](docs/configuration.md) · [Skills](docs/skills.md) · [Plugins](docs/plugins.md) · [MCP](docs/mcp.md) · [Sessions](docs/sessions.md) · [Architecture](docs/architecture.md)
