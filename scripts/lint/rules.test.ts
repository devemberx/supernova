import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { lintBranchName, lintCommitMessage, lintPrBody, lintPrTitle, lintTagName, parsePrTemplate } from './rules.ts';

const template = parsePrTemplate(readFileSync(new URL('../../.github/pull_request_template.md', import.meta.url), 'utf8'));

const ok = (issues: string[]) => assert.deepEqual(issues, []);
const fails = (issues: string[], pattern: RegExp) =>
  assert.ok(issues.some((i) => pattern.test(i)), `expected ${pattern} in ${JSON.stringify(issues)}`);

test('template is the single source of the checklist', () => {
  assert.ok(template.checklist.length >= 4);
});

test('accepts valid commit messages', () => {
  ok(lintCommitMessage('feat(docs): add unslop skill'));
  ok(lintCommitMessage('feat: add unslop skill'));
  ok(lintCommitMessage('sync(unslop): upstream a1b2c3d \u2192 e4f5g6h'));
  ok(lintCommitMessage('fix!: drop node 20 support'));
  ok(lintCommitMessage('docs: update README links'));
  ok(lintCommitMessage('docs: GitHub ruleset notes'));
  ok(lintCommitMessage('chore(ci): bump actions\n\nLonger body text.\nNote: this line stays a sentence.\n\nMore text.'));
  ok(lintCommitMessage('feat: add x\r\n\r\nbody'));
  ok(lintCommitMessage('feat: add x\n# Please enter the commit message\n', { stripComments: true }));
  ok(lintCommitMessage("Merge branch 'main' into feat/x", { merging: true }));
  ok(lintCommitMessage('feat(docs): add unslop skill (#12)', { ci: true, onMain: true }));
});

test('rejects non-Latin script anywhere', () => {
  fails(lintCommitMessage('feat(docs): \uc2a4\ud0ac \ucd94\uac00'), /non-Latin/);
  fails(lintCommitMessage('feat(docs): add skill\n\n\uc124\uba85\uc785\ub2c8\ub2e4'), /non-Latin/);
  fails(lintCommitMessage('fix: \u4fee\u6b63'), /non-Latin/);
  fails(lintCommitMessage('fixup! \ud55c\uad6d\uc5b4'), /non-Latin/);
});

test('comment-looking lines are checked unless git strips them', () => {
  fails(lintCommitMessage('#\ud55c\uad6d\uc5b4 \uc81c\ubaa9\n\nfeat: add b'), /must look like|non-Latin/);
  fails(lintCommitMessage('feat: add a\n\n# \ud55c\uad6d\uc5b4 \ubcf8\ubb38 \uc904'), /non-Latin/);
  fails(
    lintCommitMessage('feat: add c\n\n# ------------------------ >8 ------------------------\n\n\uac00\uc704\uc120 \uc544\ub798 \ud55c\uad6d\uc5b4'),
    /non-Latin/,
  );
});

test('git-generated subjects are not a free pass', () => {
  fails(lintCommitMessage('Merge branch of nothing, just free text With Any Format.'), /must look like/);
  fails(lintCommitMessage('Revert "feat(docs): add x"'), /must look like/);
  ok(lintCommitMessage('revert: feat(docs): add x'));
});

test('rejects malformed headers', () => {
  fails(lintCommitMessage('added a skill'), /must look like/);
  fails(lintCommitMessage('feature: add x'), /unknown type/);
  fails(lintCommitMessage('feat: Add x'), /lowercase/);
  fails(lintCommitMessage('fix: A Bad Subject'), /lowercase/);
  ok(lintCommitMessage('docs: GitHub notes'));
  ok(lintCommitMessage('docs: README fixes'));
  fails(lintCommitMessage('feat: add x.'), /period/);
  fails(lintCommitMessage('sync: upstream bump'), /skill name as its scope/);
  fails(lintCommitMessage('sync(docs/unslop): upstream bump'), /skill name as its scope/);
  fails(lintCommitMessage('feat(docs/unslop): add unslop'), /one kebab-case name/);
  fails(lintCommitMessage('feat(Docs_Bundle): add x'), /kebab-case/);
  fails(lintCommitMessage(`feat: ${'x'.repeat(80)}`), /limit is 72/);
  fails(lintCommitMessage('feat: add x\nno blank line'), /blank line/);
});

test('autosquash commits pass locally but not in CI', () => {
  ok(lintCommitMessage('fixup! feat: add x'));
  fails(lintCommitMessage('fixup! feat: add x', { ci: true }), /squashed/);
});

const checklist = (mark = 'x') => template.checklist.map((c) => `- [${mark}] ${c}`).join('\n');
const body = (list = checklist()) => `
## Summary

Adds the unslop skill.

## Checklist

${list}
`;

test('PR: valid cases', () => {
  ok(lintPrTitle('feat(docs): add unslop skill'));
  ok(lintPrBody(body(), template));
  ok(lintPrBody(body(checklist().replace(/\n/, ' (N/A)\n')), template));
});

test('PR: title rules', () => {
  fails(lintPrTitle('Add skill'), /must look like/);
  fails(lintPrTitle(`feat: ${'x'.repeat(62)}`), /limit is 65/);
});

test('PR: body structure cannot be dodged', () => {
  fails(lintPrBody('just text', template), /missing section/);
  fails(lintPrBody(body(checklist(' ')), template), /not checked/);
  fails(lintPrBody(body(''), template), /checklist item is missing/);
  fails(lintPrBody(`${body(checklist(' '))}\n## Checklist\n`, template), /more than once/);
  fails(lintPrBody(body(checklist(' ').replace(/^- /gm, '+ ')), template), /not checked/);
  fails(lintPrBody(body(checklist(' ').replace(/^- /gm, '1. ')), template), /not checked/);
  fails(lintPrBody(`\`\`\`\n${body()}\n\`\`\``, template), /missing section/);
  fails(lintPrBody(`${body()}\n\ud55c\uad6d\uc5b4 \uc124\uba85`, template), /non-Latin/);
});

test('PR: skill provenance stays out of the body', () => {
  const table = '| Skill | Upstream (URL @ commit) | License |\n|---|---|---|\n| unslop | https://github.com/cursor/plugins @ 3d3c42e | MIT |';
  fails(lintPrBody(`${body()}\n## Source & license\n\n${table}\n`, template), /not in the template/);
  fails(lintPrBody(`${body()}\n## Type of change\n\n- [x] New skill\n`, template), /not in the template/);
});

test('branch names follow <type>/<short-description>', () => {
  ok(lintBranchName('feat/add-unslop'));
  ok(lintBranchName('sync/docs-unslop'));
  ok(lintBranchName('ci/pin-node-24'));
  ok(lintBranchName('main'));
  fails(lintBranchName('release-please--branches--main--components--docs'), /must look like/);
  fails(lintBranchName('test-branch'), /must look like/);
  fails(lintBranchName('feature/add-x'), /must look like/);
  fails(lintBranchName('feat/Add_X'), /must look like/);
  fails(lintBranchName('feat/add-x/more'), /must look like/);
  fails(lintBranchName('feat/'), /must look like/);
  fails(lintBranchName('feat/\uae30\ub2a5'), /must look like/);
  fails(lintBranchName(`feat/${'a'.repeat(50)}`), /limit is 50/);
});

test('trailers are not used', () => {
  fails(lintCommitMessage('feat: add x\n\nBody.\n\nCo-Authored-By: A <a@b.c>'), /trailer/);
  fails(lintCommitMessage('feat: add x\n\nSigned-off-by: A <a@b.c>'), /trailer/);
  fails(lintCommitMessage('feat: add x\n\nBody.\nco-authored-by: A <a@b.c>\nMore.'), /trailer/);
  fails(lintCommitMessage('feat: add x\n\nBody.\n\nRefs: 123\nPart-of: docs'), /Key: value/);
  fails(lintCommitMessage('feat: add x\n\nCo-Authored-By: \ud64d\uae38\ub3d9 <a@b.c>'), /trailer|non-Latin/);
  fails(lintCommitMessage("Merge branch 'x'\n\nSigned-off-by: A <a@b.c>", { merging: true }), /trailer/);
});

test('PR summary stays short', () => {
  const long = body().replace('Adds the unslop skill.', 'x'.repeat(401));
  const edge = body().replace('Adds the unslop skill.', 'x'.repeat(400));
  fails(lintPrBody(long, template), /401 characters; keep it within 400/);
  ok(lintPrBody(edge, template));
  ok(lintPrBody(edge.replace('## Summary\n', '## Summary\n<!-- a long hidden note that does not count -->\n'), template));
});

test('PR summary cannot hide text in fences or extra sections', () => {
  const fenced = body().replace('Adds the unslop skill.', `Short.\n\n\`\`\`\n${'x'.repeat(2000)}\n\`\`\``);
  fails(lintPrBody(fenced, template), /keep it within 400/);
  fails(lintPrBody(`${body()}\n## Anything\n\nmore`, template), /not in the template/);
});

test('release tags', () => {
  ok(lintTagName('stardust@v1.2.0'));
  ok(lintTagName('stardust@v0.1.0-rc.1'));
  fails(lintTagName('v1.2.0'), /<plugin>@v1.2.3/);
  fails(lintTagName('stardust-v1.2.0'), /<plugin>@v1.2.3/);
});

test('commit body stays within 150 characters', () => {
  ok(lintCommitMessage(`feat: add x\n\n${'w'.repeat(90)}\n${'w'.repeat(59)}`));
  fails(lintCommitMessage(`feat: add x\n\n${'w'.repeat(90)}\n${'w'.repeat(60)}`), /151 characters; keep it within 150/);
  fails(lintCommitMessage(`feat: add x\n\n${'w '.repeat(40)}\n\n${'w '.repeat(40)}`), /keep it within 150/);
  ok(lintCommitMessage(`fixup! feat: add x\n\n${'w'.repeat(99)}\n${'w'.repeat(99)}`));
});
