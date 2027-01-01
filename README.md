# supernova

supernova gathers useful general-purpose skills from public repositories into one plugin, stardust, for Claude Code, Codex, GitHub Copilot CLI, Antigravity CLI, and Grok Build (formerly Cursor). Install it instead of several large plugins whose other skills you do not use.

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

Then run `/hooks` in Codex and approve the stardust `SessionStart` hook. It tells the agent which skills to load first. The skills work without it, but Codex may load them less often.

**GitHub Copilot CLI**

```sh
copilot plugin marketplace add devemberx/supernova
copilot plugin install stardust@supernova
```

**Antigravity CLI**

```sh
agy plugin install https://github.com/devemberx/supernova
```

**Grok Build (formerly Cursor)**

```sh
grok plugin marketplace add devemberx/supernova
grok plugin install stardust@supernova --trust
```

Grok requires `--trust` to confirm that you trust the plugin, because plugins can run code on your machine.

## Skills

[CATALOG.md](CATALOG.md) lists every skill, grouped by the repository it comes from. For each skill, it shows a summary, the pinned upstream commit, whether the agent loads the skill on its own, what supernova changed in it, and the license.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md). Coding agents also follow [AGENTS.md](AGENTS.md).
