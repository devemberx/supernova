# Contributing to supernova

Write everything in English: code, commit messages, PRs, and release notes.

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

Agent rules are in [AGENTS.md](AGENTS.md). Codex and Claude Code 2.1.277 or later read that file directly. Do not add a `CLAUDE.md`. Claude Code reads `AGENTS.md` only when there is no `CLAUDE.md`.

A Claude Code session enables the git hooks when it starts. A Codex session does the same, but only in a trusted project and only after you approve its hooks:

1. Trust the project when Codex asks. To trust it ahead of time, set `trust_level = "trusted"` for this path under `[projects]` in `~/.codex/config.toml`.
2. Run `/hooks` in Codex and approve the `SessionStart` and `PreToolUse` hooks.

Codex ties each approval to the hook definition. When `.codex/hooks.json` changes, approve the hooks again.

## Branches

Work on a branch. `main` changes only through PRs.

Name each branch `<type>/<description>`, where:

- `<type>` is one of the [commit types](#commit-messages).
- `<description>` is lowercase kebab-case.
- The full name is at most 50 characters.

```
feat/add-unslop
sync/unslop
ci/pin-node-24
```

## Commit messages

Follow [Conventional Commits](https://www.conventionalcommits.org/): `type(scope)!: subject`.

- Keep the header at most 72 characters.
- Start the subject in lowercase, and do not end it with a period.
- Give `sync`, `patch`, and `remove` the skill name as their scope. For other types, the scope is optional and is one kebab-case name, usually a skill name.
- The body is optional. If you add one, leave a blank line after the header and say only why, in at most 150 characters. Wrap it at 100 characters.
- Split a large change into smaller commits instead of writing a long body.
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
feat(unslop): add from pstack
sync(unslop): upstream a1b2c3d -> e4f5g6h
patch(tdd): shorten trigger description to avoid overlap
remove(csv-tool): upstream relicensed to CC-BY-NC-4.0
revert: feat(unslop): add from pstack
```

## Pull requests

Every PR is squash-merged, so its title becomes the commit on `main`.

- Write the title as a commit header of at most 65 characters. GitHub appends ` (#123)` to it on merge.
- Write the body from `.github/pull_request_template.md`. Keep every section, and follow the comment under each heading.

The checker reads the checklist from the template. To change the checklist, edit the template.

Check a PR before you open it:

```sh
node scripts/lint/pr.ts --title "feat(unslop): add from pstack" --body-file pr.md
```

## The stardust plugin

The repository root is the `stardust` plugin. Every agent installs it from there, so keep the root free of folders that an agent loads as plugin content, such as `commands/`, `agents/`, `hooks/`, or `rules/`.

### Vendored skills

Put each skill in `skills/<skill>/`, and keep the upstream license file next to `SKILL.md`. Record where every skill comes from in `sources.json`, keyed by the skill folder name:

```json
{
  "unslop": {
    "url": "https://github.com/cursor/plugins",
    "commit": "<full commit sha>",
    "path": "pstack/skills/unslop",
    "license": "MIT",
    "summary": "Cut AI tells from any writing.",
    "patches": []
  }
}
```

- Give every skill folder an entry, and remove the entry when you remove the folder.
- Set `license` to one of these SPDX ids: `MIT`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`, `ISC`, `0BSD`, or `CC-BY-4.0`.
- Write `summary` yourself, as one English line of at most 80 characters. Do not copy the upstream `description`. It usually says when to trigger the skill, not what the skill does.
- List each change you make to the upstream files in `patches`, as one English line of at most 100 characters. Leave it as `[]` when the files match the pinned commit.
- When a skill names a manual-only skill in this plugin, link that skill's `SKILL.md` by relative path on the same line, such as `[**unslop**](../unslop/SKILL.md)`. Agents cannot load a manual-only skill by name.
- When a skill calls another skill as `<plugin>:<skill>`, use `stardust` as the plugin, such as `stardust:test-driven-development`. Upstream skills often name their own plugin.
- CI fails on either problem. Fix it in a `patch(skill)` commit.

Add a skill in two steps, so the history shows what differs from upstream:

1. A `feat(skill)` commit with the upstream files unchanged.
2. A `patch(skill)` commit for each local change. The commit-msg hook and CI reject a `patch` commit when the skill has no entry in `patches`.

### Skill catalog

[CATALOG.md](CATALOG.md) lists every skill, grouped by upstream repository. `npm run catalog` checks every skill and then generates the file from `skills/` and `sources.json`. Do not edit it by hand.

When you stage changes to `skills/`, `sources.json`, or the code that generates the catalog, the pre-commit hook regenerates `CATALOG.md` and stages it. CI fails if `CATALOG.md` does not match them.

### Agent manifests

Each agent reads its own manifest:

| File | Read by |
|---|---|
| `.claude-plugin/plugin.json` | Claude Code and GitHub Copilot CLI |
| `.claude-plugin/marketplace.json` | Claude Code and GitHub Copilot CLI |
| `.codex-plugin/plugin.json` and `.agents/plugins/marketplace.json` | Codex |
| `.antigravity-plugin/plugin.json` | Antigravity CLI |
| `.cursor-plugin/plugin.json` | Cursor |

Edit only `.claude-plugin/plugin.json`. `npm run manifests` generates the other files from it, and the pre-commit hook runs it when you stage any of them or `scripts/lint/manifests.ts`. CI fails if a generated file does not match.

### Session start context

At the start of a session, `bootstrap/session-start` prints [bootstrap/context.md](bootstrap/context.md) and the path of the skills folder. The text tells the agent which skills to load first and how to find a skill that another skill names. Claude Code and Codex add it to the model's context. The other agents do not run this hook.

- When you add or remove a skill that agents load on their own, update `bootstrap/context.md`. `npm test` fails if the two do not match.
- `bootstrap/hooks.json` declares the hook for both agents. Codex asks users to approve it in `/hooks`, and asks again when the declaration changes.

## Releases

The plugin version is in `.claude-plugin/plugin.json`. To release it:

1. Merge a PR that sets the new `version` in `.claude-plugin/plugin.json`. The pre-commit hook copies it to the other manifests.
2. Tag that commit on `main` as `stardust@vX.Y.Z` and push the tag: `git tag stardust@v1.2.0 && git push origin stardust@v1.2.0`.

The tag starts `.github/workflows/release.yml`, which:

1. Checks that the tag points at `main`, matches `plugin.json`, and is greater than the previous published release, with a bump that fits the changes (table below).
2. Runs the harness tests, the license check, and the manifest check.
3. Writes the release notes from the commits that changed `skills/`, `bootstrap/`, `sources.json`, or a manifest, grouped by type.
4. Publishes a GitHub release with the notes and `stardust-vX.Y.Z.zip`, which holds only the plugin files. A version with a suffix such as `-rc.1` is published as a pre-release.

If a step fails, nothing is published. Delete the tag, fix the problem, and tag again.

| Changes since the previous release | Minimum bump |
|---|---|
| `remove`, or any type with `!` | major |
| `feat` | minor |
| `sync`, `patch`, `fix`, and the rest | patch |

## Where the checks run

| Check | When it runs | What it checks |
|---|---|---|
| Git hooks in `.githooks/` | on commit and push | commit messages, commits on `main`, pushes to `main`, and branch names. The pre-commit hook also regenerates `CATALOG.md` and the agent manifests. |
| Agent hook `scripts/hooks/guard.sh` | before each shell command and file edit in Claude Code and Codex | skipped hooks, git config that changes hooks or aliases, branch and tag names, pushes to `main`, `gh pr` and `gh release` commands, `gh api` writes and repository settings, merges of PRs that change the checks, and changes to the files that run the checks |
| `.github/workflows/pr-checks.yml` | on every PR | every commit, the branch name, the PR title and body, `patch` commits against `patches`, skill sources, licenses, and references between skills, `CATALOG.md`, and the agent manifests |
| `.github/workflows/post-merge-audit.yml` | on every push to `main` | every commit that reached `main`, skill sources, licenses, and references between skills, `CATALOG.md`, and the agent manifests |
| `.github/workflows/release.yml` | on every pushed `stardust@vX.Y.Z` tag | the tag, version and bump, tests and licenses, then publishes the release |

The `main` ruleset requires the `PR checks` status check from `pr-checks.yml`. That workflow runs the checker from the base branch, so a change to `scripts/lint/` takes effect in CI only after it merges. When a PR changes the code that generates `CATALOG.md` or the agent manifests, that check only reports in the PR, and the post-merge audit runs the new code.

Git hooks do not run for `git revert --no-edit`, `git cherry-pick`, `git rebase --autosquash`, or `git am`. CI still checks those commits.

Claude Code asks you before it edits the files that run the checks, and Codex cannot edit them. Agents cannot merge a PR that changes those files, so a person reviews and merges it.

CI rejects commits made in the GitHub web UI, such as `Update README.md`, and PRs opened by bots. Rewrite them before you merge.
