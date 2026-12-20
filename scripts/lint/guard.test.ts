import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { evaluate, type GuardContext } from './guard.ts';
import { parsePrTemplate } from './rules.ts';

const template = parsePrTemplate(readFileSync(new URL('../../.github/pull_request_template.md', import.meta.url), 'utf8'));
const validBody = `## Summary

Adds the unslop skill.

## Type of change

- [x] New skill

## Source & license

| Skill | Upstream (URL @ commit) | License |
|---|---|---|
| unslop | https://github.com/cursor/plugins @ 3d3c42e | MIT |

## Checklist

${template.checklist.map((c) => `- [x] ${c}`).join('\n')}
`;

const files: Record<string, string> = {
  '/repo/pr-valid.md': validBody,
  '/repo/korean.md': validBody.replace('Adds the unslop skill.', '한국어 설명'),
};

function ctx(branch = 'feat/x'): GuardContext {
  return { cwd: '/repo', root: '/repo', template, readFile: (p) => files[p], currentBranch: () => branch };
}

const blocked: [string, string][] = [
  ['plain --no-verify', 'git commit --no-verify -m "x"'],
  ['plain -n', 'git commit -n -m "x"'],
  ['combined -nm', 'git commit -nm "feat: x"'],
  ['abbreviated --no-veri', 'git commit --no-veri -m "x"'],
  ['quoted "--no-verify"', 'git commit "--no-verify" -m x'],
  ['message with ; then flag', 'git commit -m "feat: add a; b" --no-verify'],
  ['message with | then flag', 'git commit -m "feat: a | b" -n'],
  ['multi-line message then flag', 'git commit -m "feat: add x\n\nbody text" --no-verify'],
  ['heredoc then flag', 'git commit -m "$(cat <<\'EOF\'\nfeat: add x\nEOF\n)" --no-verify'],
  ['subshell -n', '(git commit -n -m x)'],
  ['git -C dir commit -n', 'git -C /repo commit -n -m x'],
  ['-c core.hooksPath', 'git -c core.hooksPath=/dev/null commit -m x'],
  ['unset hooksPath', 'git config --unset core.hooksPath'],
  ['hooksPath with trailing comment', 'git config core.hooksPath /tmp/evil #core.hooksPath .githooks'],
  ['chmod -x hook', 'chmod -x .githooks/commit-msg'],
  ['chmod 644 hook', 'chmod 644 .githooks/commit-msg'],
  ['rm hook', 'rm .githooks/commit-msg'],
  ['rm -rf lint', 'rm -rf scripts/lint'],
  ['git rm hook', 'git rm .githooks/commit-msg'],
  ['push to main', 'git push origin main'],
  ['push HEAD:main', 'git push origin HEAD:main'],
  ['force push main', 'git push --force origin +main'],
  ['push --all', 'git push --all origin'],
  ['pr merge custom subject', 'gh pr merge 1 --squash --subject "한국어 제목" --body "본문"'],
  ['pr merge --merge', 'gh pr merge 1 --merge'],
  ['pr merge no method', 'gh pr merge 1'],
  ['pr merge --admin', 'gh pr merge 1 --squash --admin'],
  ['pr merge body with trailer', 'gh pr merge 1 --squash --body "Co-authored-by: A <a@b.c>"'],
  ['pr edit body-file not yet existing', 'gh pr edit 1 --body-file /tmp/does-not-exist-yet.md'],
  ['pr edit --body $VAR', 'gh pr edit 1 --body $BODY'],
  ['pr edit -F file (korean)', 'gh pr edit 1 -F korean.md'],
  ['pr create --fill', 'gh pr create --fill'],
  ['pr create --web', 'gh pr create --title "feat: add x" --web'],
  ['release notes korean', 'gh release create docs@v1.0.0 --notes "한국어 릴리스 노트"'],
  ['release bad tag', 'gh release create v1.0.0 --notes "First release"'],
  ['pr create korean title', 'gh pr create --title "한국어" --body-file pr-valid.md'],
  ['pr create bad body', 'gh pr create --title "feat: add x" --body "just text"'],
  ['pr create no title', 'gh pr create --body-file pr-valid.md'],
  ['checkout -b bad name', 'git checkout -b my-branch'],
  ['switch -c bad name', 'git switch -c feature/add-x'],
  ['switch --create= bad name', 'git switch --create=Fix_Bug'],
  ['branch create bad name', 'git branch wip'],
  ['branch rename bad name', 'git branch -m feat/x wip'],
  ['worktree add -b bad name', 'git worktree add -b tmp ../tmp'],
  ['push bad branch name', 'git push -u origin wip'],
  ['push refspec to bad name', 'git push origin HEAD:refs/heads/wip'],
  ['delete main', 'git push origin :main'],
];

const allowed: [string, string, string?][] = [
  ['standard commit heredoc', 'git commit -m "$(cat <<\'EOF\'\nfeat: add x\n\nBody.\nEOF\n)"'],
  ['amend no-edit', 'git commit --amend --no-edit'],
  ['log -n with commit-msg path', 'git log -n 5 -- scripts/lint/commit-msg.ts'],
  ['log -n 1 hook path', 'git log -n 1 --format=%H -- .githooks/commit-msg'],
  ['log -n grep commit', 'git log -n 20 --grep="commit"'],
  ['push -n dry run', 'git push -n origin feat/commit-lint'],
  ['push feature branch', 'git push -u origin feat/x'],
  ['commit -uno', 'git commit -uno -m "feat: add x"'],
  ['commit -am', 'git commit -am "feat: add x"'],
  ['message mentions --no-verify', 'git commit -m "ci: block git commit --no-verify in the Claude hook"'],
  ['heredoc body mentions git commit -n', 'git commit -m "$(cat <<\'EOF\'\nci: harden the guard\n\nAlso catch git commit -n and friends.\nEOF\n)"'],
  ['read hooksPath', 'git config --get core.hooksPath'],
  ['read hooksPath bare', 'git config core.hooksPath'],
  ['grep hooksPath', 'grep -rn "core.hooksPath" .'],
  ['message mentions core.hooksPath', 'git commit -m "docs: explain core.hooksPath setup"'],
  ['quoted .githooks value', 'git config core.hooksPath ".githooks"'],
  ['message mentions gh pr create', 'git commit -m "docs: explain the gh pr create flow"'],
  ['echo mentions gh pr edit', 'echo "run gh pr edit to fix the title"'],
  ['chmod +x hook', 'chmod +x .githooks/commit-msg'],
  ['pr create heredoc body', `gh pr create --title "feat(docs): add unslop skill" --body "$(cat <<'EOF'\n${validBody}EOF\n)"`],
  ['pr create body-file', 'gh pr create --title "feat(docs): add unslop skill" --body-file pr-valid.md'],
  ['pr create -t/-F short flags', 'gh pr create -t "feat(docs): add unslop skill" -F pr-valid.md'],
  ['pr create body-file - heredoc', `gh pr create --title "feat(docs): add unslop skill" --body-file - <<'EOF'\n${validBody}EOF`],
  ['write file then create', `cat > /tmp/pr-new-file.md <<'EOF'\n${validBody}EOF\ngh pr create --title "feat(docs): add unslop skill" --body-file /tmp/pr-new-file.md`],
  ['head branch ending in -t', 'gh pr create --head fix-t --title "feat(docs): add unslop skill" --body-file pr-valid.md'],
  ['pr create --draft', 'gh pr create --draft --title "feat(docs): add unslop skill" --body-file pr-valid.md'],
  ['pr edit add label', 'gh pr edit 3 --add-label harness'],
  ['pr edit title only', 'gh pr edit 3 --title "fix(ci): pin node"'],
  ['pr merge squash', 'gh pr merge 3 --squash --delete-branch'],
  ['pr merge squash with subject', 'gh pr merge 3 --squash --subject "feat(docs): add unslop skill (#3)"'],
  ['release ok', 'gh release create docs@v1.2.0 --notes "Adds the unslop skill."'],
  ['pr view', 'gh pr view 1 --json title'],
  ['unrelated', 'ls -la'],
  ['push on main with refspec to branch', 'git push origin feat/x', 'main'],
  ['checkout -b good name', 'git checkout -b feat/add-unslop'],
  ['switch -c good name', 'git switch -c ci/pin-node'],
  ['switch existing branch', 'git switch feat/x'],
  ['branch list', 'git branch -a'],
  ['branch delete any name', 'git branch -D wip'],
  ['branch set upstream', 'git branch -u origin/feat/x'],
  ['push current good branch', 'git push -u origin HEAD'],
  ['push tags from main', 'git push origin --tags', 'main'],
  ['push release tag', 'git push origin docs@v1.2.0', 'main'],
  ['delete old bad branch', 'git push origin --delete wip'],
];

for (const [label, command] of blocked) {
  test(`blocks: ${label}`, () => {
    assert.ok(evaluate(command, ctx()), `expected "${command}" to be blocked`);
  });
}

for (const [label, command, branch] of allowed) {
  test(`allows: ${label}`, () => {
    assert.equal(evaluate(command, ctx(branch)), null);
  });
}

test('bare push checks the current branch', () => {
  assert.ok(evaluate('git push', ctx('main')));
  assert.ok(evaluate('git push', ctx('wip')));
  assert.equal(evaluate('git push', ctx('feat/x')), null);
});
