# Contributing to supernova

Write everything in English: code, commit messages, PRs, and release notes. Do not write code comments.

Git hooks, an agent hook, and CI enforce the formats for branches, commits, PRs, skills, and releases. See [Where the checks run](#where-the-checks-run).

## Set up

You need Node.js 22.18 or later. There are no packages to install.

```sh
npm run setup
npm test
```

`npm run setup` sets `core.hooksPath` to `.githooks`. Without Node.js 22.18 or later, the git hooks refuse every commit and the agent hook refuses every `git` and `gh` command.

CI does not run the tests. Run `npm test` yourself when you change `scripts/`.

### Coding agents

Agent rules are in [AGENTS.md](AGENTS.md). Codex reads that file directly, and Claude Code imports it through `CLAUDE.md`.

A Claude Code session enables the git hooks when it starts. A Codex session does the same, but only in a trusted project and only after you approve its hooks:

1. Trust the project when Codex asks. To trust it ahead of time, set `trust_level = "trusted"` for this path under `[projects]` in `~/.codex/config.toml`.
2. Run `/hooks` in Codex and approve the `SessionStart` and `PreToolUse` hooks.

Codex ties each approval to the hook definition. When `.codex/hooks.json` changes, approve the hooks again.

## Branches

Work on a branch. `main` changes only through squash-merged PRs.

Name each branch `<type>/<description>`, where:

- `<type>` is one of the [commit types](#commit-messages).
- `<description>` is lowercase kebab-case.
- The full name is at most 50 characters.

```
feat/add-unslop
sync/docs-unslop
ci/pin-node-24
```

Branches that release-please creates are exempt.

## Commit messages

Follow [Conventional Commits](https://www.conventionalcommits.org/): `type(scope)!: subject`.

- Keep the header at most 72 characters.
- Start the subject in lowercase, and do not end it with a period.
- Give `sync`, `patch`, and `remove` a `bundle/skill` scope. For other types, the scope is optional and is either `bundle` or `bundle/skill`.
- Leave a blank line after the header. Wrap the body at 100 characters. A line with a URL can be longer.
- Use Latin script only.
- Do not add trailers such as `Co-Authored-By:` or `Signed-off-by:`. A last paragraph made only of `Key: value` lines also counts as trailers, so reword it as a sentence.
- Squash `fixup!` commits before you merge. CI rejects them.

| Type | Use for |
|---|---|
| `feat` | add a skill or a capability |
| `fix` | fix a defect in our own files |
| `sync` | follow an upstream change with no local edits |
| `patch` | change our local patch on top of an upstream skill |
| `remove` | drop a skill |
| `docs`, `refactor`, `test`, `ci`, `build`, `chore`, `revert` | the usual meaning |

```
feat(docs): add unslop skill
sync(docs/unslop): upstream a1b2c3d -> e4f5g6h
patch(debugging/tdd): shorten trigger description to avoid overlap
remove(data/csv-tool): upstream relicensed to CC-BY-NC-4.0
revert: feat(docs): add unslop skill
```

## Pull requests

Every PR is squash-merged, so its title becomes the commit on `main`.

- Write the title as a commit header of at most 65 characters. GitHub appends ` (#123)` to it on merge.
- Start the body from `.github/pull_request_template.md`, and keep every section.
- Check every checklist item. If an item does not apply, check it and add `(N/A)`.
- If the title type is `feat` or `sync`, or you check **New skill** or **Upstream sync**, fill in **Source & license**. Add one row per skill with `https://... @ <commit sha>` and an allowed license.
- If the title type is `sync`, check **Upstream sync**.

The checker reads the change types and the checklist from the template. To change them, edit the template.

Check a PR before you open it:

```sh
node scripts/lint/pr.ts --title "feat(docs): add unslop skill" --body-file pr.md
```

## Vendored skills

Put each skill in `plugins/<bundle>/skills/<skill>/`. Keep the upstream license file next to `SKILL.md`, and add an `UPSTREAM.json`:

```json
{
  "url": "https://github.com/cursor/plugins",
  "commit": "<full 40-character sha>",
  "path": "pstack/skills/unslop",
  "license": "MIT"
}
```

Set `license` to one of these SPDX ids: `MIT`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`, `ISC`, `0BSD`, or `CC-BY-4.0`.

Check the skills:

```sh
node scripts/lint/licenses.ts plugins
```

## Releases

Version each bundle on its own, and tag a release `<bundle>@vX.Y.Z`. Release notes are generated from commit messages. Edit them by hand in the release PR.

| Change | Version bump |
|---|---|
| remove or rename a skill | major |
| add a skill | minor |
| `sync`, `patch`, or `fix` | patch |

## Where the checks run

| Check | When it runs | What it checks |
|---|---|---|
| Git hooks in `.githooks/` | on commit and push | commit messages, commits on `main`, pushes to `main`, and branch names |
| Agent hook `scripts/hooks/guard.sh` | before each shell command in Claude Code and Codex | skipped hooks, `core.hooksPath`, branch names, pushes to `main`, `gh pr` and `gh release` commands, and moves or deletes of the files that run these checks |
| `.github/workflows/pr-checks.yml` | on every PR | every commit, the branch name, the PR title and body, and skill licenses |
| `.github/workflows/post-merge-audit.yml` | on every push to `main` | every commit that reached `main`, and skill licenses |

The `main` ruleset requires the `PR checks` status check from `pr-checks.yml`. That workflow runs the checker from the base branch, so a change to `scripts/lint/` takes effect in CI only after it merges.

Git hooks do not run for `git revert --no-edit`, `git cherry-pick`, `git rebase --autosquash`, or `git am`. CI still checks those commits.

CI rejects commits made in the GitHub web UI, such as `Update README.md`, and PRs opened by bots. Rewrite them before you merge.
