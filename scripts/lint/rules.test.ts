import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { lintBranchName, lintCommitMessage, lintPrBody, lintPrTitle, lintTagName, parsePrTemplate } from './rules.ts';

const template = parsePrTemplate(readFileSync(new URL('../../.github/pull_request_template.md', import.meta.url), 'utf8'));

const ok = (issues: string[]) => assert.deepEqual(issues, []);
const fails = (issues: string[], pattern: RegExp) =>
  assert.ok(issues.some((i) => pattern.test(i)), `expected ${pattern} in ${JSON.stringify(issues)}`);

test('template is the single source of change types and checklist', () => {
  assert.ok(template.types.includes('New skill'));
  assert.ok(template.types.includes('Upstream sync'));
  assert.ok(template.checklist.length >= 4);
});

test('accepts valid commit messages', () => {
  ok(lintCommitMessage('feat(docs): add unslop skill'));
  ok(lintCommitMessage('feat: add unslop skill'));
  ok(lintCommitMessage('sync(docs/unslop): upstream a1b2c3d \u2192 e4f5g6h'));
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
  fails(lintCommitMessage('sync: upstream bump'), /bundle\/skill/);
  fails(lintCommitMessage('sync(docs): upstream bump'), /bundle\/skill/);
  fails(lintCommitMessage('feat(Docs_Bundle): add x'), /kebab-case/);
  fails(lintCommitMessage(`feat: ${'x'.repeat(80)}`), /limit is 72/);
  fails(lintCommitMessage('feat: add x\nno blank line'), /blank line/);
});

test('autosquash commits pass locally but not in CI', () => {
  ok(lintCommitMessage('fixup! feat: add x'));
  fails(lintCommitMessage('fixup! feat: add x', { ci: true }), /squashed/);
});

const checklist = (mark = 'x') => template.checklist.map((c) => `- [${mark}] ${c}`).join('\n');
const body = (types: string[], rows: string, list = checklist()) => `
## Summary

Adds the unslop skill.

## Type of change

${template.types.map((t) => `- [${types.includes(t) ? 'x' : ' '}] ${t}`).join('\n')}

## Source & license

| Skill | Upstream (URL @ commit) | License |
|:---|:---:|---:|
${rows}

## Checklist

${list}
`;
const row = '| unslop | https://github.com/cursor/plugins @ 3d3c42e | MIT |';
const empty = '| | | |';
const harness = ['Harness, CI or docs'];

test('PR: valid cases', () => {
  ok(lintPrTitle('feat(docs): add unslop skill'));
  ok(lintPrBody(body(['New skill'], row), template, { title: 'feat(docs): add unslop skill' }));
  ok(lintPrBody(body(['New skill'], '| x | https://example.com/x @ 0123abc | BSD-3-Clause |'), template));
  ok(lintPrBody(body(harness, empty), template, { title: 'ci: pin node' }));
  ok(lintPrBody(body(harness, empty, checklist().replace(/\n/, ' (N/A)\n')), template, { title: 'ci: pin node' }));
});

test('PR: title rules', () => {
  fails(lintPrTitle('Add skill'), /must look like/);
  fails(lintPrTitle(`feat: ${'x'.repeat(62)}`), /limit is 65/);
});

test('PR: body structure cannot be dodged', () => {
  fails(lintPrBody('just text', template), /missing section/);
  fails(lintPrBody(body([], empty), template), /at least one box/);
  fails(lintPrBody('## Summary\nx\n## Type of change\n- [x] y\n## Source & license\n## Checklist\n', template), /not a change type|missing/);
  fails(lintPrBody(body(harness, empty, checklist(' ')), template), /not checked/);
  fails(lintPrBody(body(harness, empty, ''), template), /checklist item is missing/);
  fails(lintPrBody(`${body(harness, empty, checklist(' '))}\n## Checklist\n`, template), /more than once/);
  fails(lintPrBody(body(harness, empty, checklist(' ').replace(/^- /gm, '+ ')), template), /not checked/);
  fails(lintPrBody(body(harness, empty, checklist(' ').replace(/^- /gm, '1. ')), template), /not checked/);
  fails(lintPrBody(`\`\`\`\n${body(harness, empty)}\n\`\`\``, template), /missing section/);
  fails(lintPrBody(`${body(harness, empty)}\n\ud55c\uad6d\uc5b4 \uc124\uba85`, template), /non-Latin/);
});

test('PR: source table is required by facts, not only by checkboxes', () => {
  fails(lintPrBody(body(['New skill'], empty), template), /one table row/);
  ok(lintPrBody(body(harness, empty), template, { title: 'feat: add a release tag check to the guard' }));
  fails(lintPrBody(body(harness, empty), template, { title: 'chore: x', changedSkills: ['unslop'] }), /one table row/);
  fails(lintPrBody(body(['New skill'], row), template, { changedSkills: ['unslop', 'grilling'] }), /row for "grilling"/);
  ok(lintPrBody(body(['New skill'], row), template, { changedSkills: ['unslop'] }));
  fails(lintPrBody(body(harness, row), template, { title: 'sync(docs/unslop): upstream a -> b' }), /Upstream sync/);
  fails(lintPrBody(body(['New skill'], '| x | github.com/x @ abc1234 | MIT |'), template), /https/);
  fails(lintPrBody(body(['New skill'], '| x | https://github.com/a/b | MIT |'), template), /commit sha/);
  fails(lintPrBody(body(['New skill'], '| x | https://x.dev @ abc1234 | CC-BY-SA-4.0 |'), template), /not allowed/);
  fails(lintPrBody(body(['New skill'], '| x | https://x.dev @ abc1234 | GPL-3.0-only |'), template), /not allowed/);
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
  const long = body(harness, empty).replace('Adds the unslop skill.', 'x'.repeat(401));
  const edge = body(harness, empty).replace('Adds the unslop skill.', 'x'.repeat(400));
  fails(lintPrBody(long, template, { title: 'ci: pin node' }), /401 characters; keep it within 400/);
  ok(lintPrBody(edge, template, { title: 'ci: pin node' }));
  ok(lintPrBody(edge.replace('## Summary\n', '## Summary\n<!-- a long hidden note that does not count -->\n'), template, { title: 'ci: pin node' }));
});

test('PR summary cannot hide text in fences or extra sections', () => {
  const fenced = body(harness, empty).replace('Adds the unslop skill.', `Short.\n\n\`\`\`\n${'x'.repeat(2000)}\n\`\`\``);
  fails(lintPrBody(fenced, template, { title: 'fix: x' }), /keep it within 400/);
  fails(lintPrBody(`${body(harness, empty)}\n## Anything\n\nmore`, template, { title: 'fix: x' }), /not in the template/);
});

test('release tags', () => {
  ok(lintTagName('docs@v1.2.0'));
  ok(lintTagName('data-analysis@v0.1.0-rc.1'));
  fails(lintTagName('v1.2.0'), /<bundle>@v1.2.3/);
  fails(lintTagName('docs-v1.2.0'), /<bundle>@v1.2.3/);
});

test('commit body stays within 150 characters', () => {
  ok(lintCommitMessage(`feat: add x\n\n${'w'.repeat(90)}\n${'w'.repeat(59)}`));
  fails(lintCommitMessage(`feat: add x\n\n${'w'.repeat(90)}\n${'w'.repeat(60)}`), /151 characters; keep it within 150/);
  fails(lintCommitMessage(`feat: add x\n\n${'w '.repeat(40)}\n\n${'w '.repeat(40)}`), /keep it within 150/);
  ok(lintCommitMessage(`fixup! feat: add x\n\n${'w'.repeat(99)}\n${'w'.repeat(99)}`));
});
