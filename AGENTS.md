# Agent rules for supernova

Read [CONTRIBUTING.md](CONTRIBUTING.md) before you change anything. It has the rules for code, branches, commits, PRs, vendored skills, and releases. The rules below add to it for coding agents.

- Never skip the checks. Do not use `--no-verify` or `git commit -n`, and do not change `core.hooksPath`.
- Unless the user asks you to change the checks, do not edit, move, or delete the files that run them: `.githooks/`, `scripts/lint/`, `scripts/hooks/`, `.claude/settings.json`, `.codex/hooks.json`, and `.github/workflows/`.
- Open a PR with `gh pr create --title "<title>" --body-file <file>`. Fill in the file from `.github/pull_request_template.md`. Do not use `--fill`, `--web`, `--editor`, or `--template`.
