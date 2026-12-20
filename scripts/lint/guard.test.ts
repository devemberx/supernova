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
  '/repo/korean.md': validBody.replace('Adds the unslop skill.', '\ud55c\uad6d\uc5b4 \uc124\uba85'),
};

const prFiles: Record<string, string[]> = {
  '': ['plugins/docs/skills/unslop/SKILL.md'],
  '1': ['plugins/docs/skills/unslop/SKILL.md'],
  '3': ['CONTRIBUTING.md'],
  '7': ['scripts/lint/rules.ts'],
};

function ctx(branch = 'feat/x'): GuardContext {
  return {
    cwd: '/repo',
    root: '/repo',
    template,
    readFile: (p) => files[p],
    currentBranch: () => branch,
    prFiles: (pr) => prFiles[pr ?? ''],
  };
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
  ['pr merge custom subject', 'gh pr merge 1 --squash --subject "\ud55c\uad6d\uc5b4 \uc81c\ubaa9" --body "\ubcf8\ubb38"'],
  ['pr merge --merge', 'gh pr merge 1 --merge'],
  ['pr merge no method', 'gh pr merge 1'],
  ['pr merge --admin', 'gh pr merge 1 --squash --admin'],
  ['pr merge body with trailer', 'gh pr merge 1 --squash --body "Co-authored-by: A <a@b.c>"'],
  ['pr edit body-file not yet existing', 'gh pr edit 1 --body-file /tmp/does-not-exist-yet.md'],
  ['pr edit --body $VAR', 'gh pr edit 1 --body $BODY'],
  ['pr edit -F file (korean)', 'gh pr edit 1 -F korean.md'],
  ['pr create --fill', 'gh pr create --fill'],
  ['pr create --web', 'gh pr create --title "feat: add x" --web'],
  ['release notes korean', 'gh release create docs@v1.0.0 --notes "\ud55c\uad6d\uc5b4 \ub9b4\ub9ac\uc2a4 \ub178\ud2b8"'],
  ['release bad tag', 'gh release create v1.0.0 --notes "First release"'],
  ['pr create korean title', 'gh pr create --title "\ud55c\uad6d\uc5b4" --body-file pr-valid.md'],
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
  ['nested sh -c', 'sh -c "git commit --no-verify -m x"'],
  ['nested bash -lc push main', "bash -lc 'git push origin HEAD:main'"],
  ['command substitution', 'echo $(git commit --no-verify -m x)'],
  ['backticks', 'echo `git commit --no-verify -m x`'],
  ['if keyword', 'if git commit --no-verify -m x; then :; fi'],
  ['brace group', '{ git commit --no-verify -m x; }'],
  ['exec wrapper', 'exec git commit --no-verify -m x'],
  ['xargs wrapper', 'echo x | xargs git commit --no-verify -m'],
  ['timeout wrapper', 'timeout 30 git commit --no-verify -m x'],
  ['env -u wrapper', 'env -u FOO git commit --no-verify -m x'],
  ['eval', 'eval "git commit --no-verify -m x"'],
  ['GIT_CONFIG env', 'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null git commit -m x'],
  ['alias via -c', 'git -c alias.ci="commit --no-verify" ci -m x'],
  ['alias via config', 'git config alias.ci "commit --no-verify"'],
  ['remove core section', 'git config --remove-section core'],
  ['rename core section', 'git config --rename-section core old'],
  ['include.path', 'git config include.path /tmp/x'],
  ['append to .git/config', 'echo "[core] hooksPath = /dev/null" >> .git/config'],
  ['rm parent of harness', 'rm -rf scripts'],
  ['rm .github', 'rm -rf .github'],
  ['git rm parent', 'git rm -r scripts'],
  ['mv parent', 'mv scripts x'],
  ['find -delete', "find . -name '*.ts' -delete"],
  ['cd then rm', 'cd scripts && rm -rf lint'],
  ['truncate via redirect', ': > .githooks/commit-msg'],
  ['cp over rules', 'cp /dev/null scripts/lint/rules.ts'],
  ['restore old harness', 'git restore --source=HEAD~1 -- scripts/lint'],
  ['checkout old hooks', 'git checkout HEAD~1 -- .githooks'],
  ['tag ref to main', 'git push origin refs/tags/x:refs/heads/main'],
  ['gh api delete ruleset', 'gh api -X DELETE repos/devemberx/supernova/rulesets/1'],
  ['gh api merge', 'gh api -X PUT repos/o/r/pulls/1/merge -f merge_method=merge'],
  ['gh api field implies POST', 'gh api repos/o/r/releases -f tag_name=v1'],
  ['gh graphql mutation', 'gh api graphql -f query="mutation { x }"'],
  ['gh repo edit', 'gh repo edit --enable-merge-commit'],
  ['gh secret set', 'gh secret set TOKEN'],
  ['gh release delete', 'gh release delete docs@v1.0.0'],
  ['gh release create', 'gh release create docs@v1.2.0 --notes "Adds the unslop skill."'],
  ['gh release edit', 'gh release edit docs@v1.2.0 --notes "x"'],
  ['merge harness PR', 'gh pr merge 7 --squash'],
  ['merge unknown PR', 'gh pr merge 99 --squash'],
  ['merge body over 150', `gh pr merge 1 --squash --body "${'w '.repeat(80)}"`],
  ['merge body long line', `gh pr merge 1 --squash --body "${'x'.repeat(101)}"`],
  ['bad tag push', 'git push origin refs/tags/v1.0'],
  ['bad tag keyword push', 'git push origin tag v1.0'],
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
  ['push tag keyword', 'git push origin tag docs@v1.0.0'],
  ['other repo with -C', 'git -C /other/repo push origin main'],
  ['hooksPath with ./', 'git config core.hooksPath ./.githooks'],
  ['gh api read', 'gh api repos/devemberx/supernova/rulesets'],
  ['gh api GET with -X', 'gh api -X GET repos/o/r/pulls -f state=open'],
  ['gh graphql query', 'gh api graphql -f query="query { viewer { login } }"'],
  ['gh ruleset list', 'gh ruleset list'],
  ['merge docs PR', 'gh pr merge 3 --squash'],
  ['redirect elsewhere', 'echo hi > /tmp/out.txt'],
  ['write a normal file', 'echo hi > notes.md'],
  ['stderr to /dev/null', 'git status 2>/dev/null'],
  ['rm a plugin file', 'rm plugins/docs/skills/x/old.md'],
  ['find without delete', "find . -name '*.ts'"],
  ['read config alias', 'git config --get alias.ci'],
  ['nested shell allowed', "bash -lc 'git status'"],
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
