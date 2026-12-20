# Agent rules for supernova

Read [CONTRIBUTING.md](CONTRIBUTING.md) before you change anything. It has the rules that every contributor follows. The rules below add to it for coding agents.

- Avoid code comments. Add one only when the code cannot show the reason, such as a workaround for a bug in a dependency.
- Never skip the checks. Do not use `--no-verify` or `git commit -n`, and do not change `core.hooksPath`.
- Unless the user asks you to change the checks, do not edit, move, or delete the files that run them: `.githooks/`, `scripts/lint/`, `scripts/hooks/`, `.claude/settings.json`, `.codex/hooks.json`, and `.github/workflows/`.
- Open a PR with `gh pr create --title "<title>" --body-file <file>`. Fill in the file from `.github/pull_request_template.md`. Do not use `--fill`, `--web`, `--editor`, or `--template`.
- Do not change repository settings, rulesets, secrets, or published releases. `gh api` is for reading only.
- Do not merge a PR that changes the files that run the checks. A person merges it.
- To release the plugin, follow "Releases" in CONTRIBUTING.md. Do not create releases with `gh release create`; the release workflow publishes them.
- Make small commits. Write the subject as what changed and, if needed, a body of at most 150 characters that says why.
