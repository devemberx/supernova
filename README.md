# supernova

supernova gathers useful general-purpose skills from public repositories into one plugin, stardust, for Claude Code, Codex, GitHub Copilot CLI, Gemini CLI, Antigravity CLI, and Cursor. Install it instead of several large plugins whose other skills you do not use.

## Install

Run the commands for your agent in a terminal, then start a new session.

**Claude Code**

```sh
claude plugin marketplace add devemberx/supernova
claude plugin install stardust@supernova
```

**Codex**

```sh
codex plugin marketplace add devemberx/supernova
codex plugin add stardust@supernova
```

**GitHub Copilot CLI**

```sh
copilot plugin marketplace add devemberx/supernova
copilot plugin install stardust@supernova
```

**Gemini CLI**

```sh
gemini extensions install https://github.com/devemberx/supernova
```

**Antigravity CLI**

```sh
agy plugin install https://github.com/devemberx/supernova
```

**Cursor**

```sh
git clone https://github.com/devemberx/supernova ~/.cursor/plugins/local/stardust
```

Then run **Developer: Reload Window** in Cursor. To update, run `git -C ~/.cursor/plugins/local/stardust pull`. On Cursor Enterprise, an admin must first turn on **Allow local plugin imports**.

## Skills

[CATALOG.md](CATALOG.md) lists every skill, grouped by the repository it comes from. For each skill, it shows a summary, the pinned upstream commit, whether the agent loads the skill on its own, what supernova changed in it, and the license.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md). Coding agents also follow [AGENTS.md](AGENTS.md).
