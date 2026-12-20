import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { lintPatchRecord, lintPluginTree } from './sources.ts';

const sha = 'a'.repeat(40);

function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'supernova-'));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

const source = (overrides: Record<string, unknown> = {}) => ({
  url: 'https://github.com/cursor/plugins',
  commit: sha,
  path: 'pstack/skills/unslop',
  license: 'MIT',
  summary: 'Cut AI tells from any writing.',
  patches: [],
  ...overrides,
});

const skill = (name: string) => ({
  [`docs/skills/${name}/SKILL.md`]: `---\nname: ${name}\n---`,
  [`docs/skills/${name}/LICENSE`]: 'MIT License',
});

const bundle = (sources: unknown, ...skills: string[]) =>
  tree({ ...Object.assign({}, ...skills.map(skill)), 'docs/sources.json': JSON.stringify(sources) });

const issuesOf = (root: string) => lintPluginTree(root).join('\n');

test('a bundle whose skills all have sources passes', () => {
  const root = bundle({ unslop: source(), why: source({ patches: ['Use Claude Code tool names'] }) }, 'unslop', 'why');
  assert.deepEqual(lintPluginTree(root), []);
});

test('an empty or missing tree passes', () => {
  assert.deepEqual(lintPluginTree(join(tmpdir(), 'does-not-exist-supernova')), []);
  assert.deepEqual(lintPluginTree(tree({ 'docs/.claude-plugin/plugin.json': '{}' })), []);
});

test('a bundle with skills needs a sources file that lists exactly its skills', () => {
  assert.match(issuesOf(tree(skill('unslop'))), /plugins\/docs\/sources\.json is missing/);
  const root = bundle({ unslop: source(), gone: source() }, 'unslop', 'why');
  assert.match(issuesOf(root), /has no entry for "why"/);
  assert.match(issuesOf(root), /lists "gone", but plugins\/docs\/skills\/gone does not exist/);
  assert.match(issuesOf(tree({ ...skill('x'), 'docs/sources.json': '{' })), /is not valid JSON/);
  assert.match(issuesOf(tree({ ...skill('x'), 'docs/sources.json': '[]' })), /must be an object keyed by skill name/);
});

test('every skill folder keeps SKILL.md and the upstream license file', () => {
  const root = tree({
    'docs/skills/a/README.md': 'x',
    'docs/sources.json': JSON.stringify({ a: source() }),
  });
  assert.match(issuesOf(root), /skills\/a has no SKILL\.md/);
  assert.match(issuesOf(root), /skills\/a has no LICENSE/);
});

test('source fields are checked', () => {
  const issues = issuesOf(
    bundle(
      {
        a: source({ license: 'GPL-3.0-only' }),
        b: source({ commit: 'abc123', url: 'http://x' }),
        c: source({ patch: ['typo'] }),
        d: 'MIT',
      },
      'a',
      'b',
      'c',
      'd',
    ),
  );
  assert.match(issues, /"a": license "GPL-3\.0-only" is not allowed/);
  assert.match(issues, /"b": "commit" must be a full/);
  assert.match(issues, /"b": "url" must be an https URL/);
  assert.match(issues, /"c" has an unknown field "patch"/);
  assert.match(issues, /"d" must be an object/);
});

test('summary is one short English line', () => {
  const check = (summary: unknown) => issuesOf(bundle({ x: source({ summary }) }, 'x'));
  assert.equal(check('x'.repeat(80)), '');
  assert.match(check(undefined), /"summary" must be a non-empty line/);
  assert.match(check('  '), /"summary" must be a non-empty line/);
  assert.match(check('x'.repeat(81)), /81 characters; keep it within 80/);
  assert.match(check('one\ntwo'), /must be one line/);
  assert.match(check('\ud55c\uad6d\uc5b4 \uc124\uba85'), /non-Latin/);
});

test('patches is a list of short English lines, empty when the skill matches upstream', () => {
  const check = (patches: unknown) => issuesOf(bundle({ x: source({ patches }) }, 'x'));
  assert.equal(check([]), '');
  assert.equal(check(['Drop the superpowers: prefix', 'x'.repeat(100)]), '');
  assert.match(check(undefined), /"patches" must be a list/);
  assert.match(check('Drop the prefix'), /"patches" must be a list/);
  assert.match(check(['']), /"patches"\[0\] must be a non-empty line/);
  assert.match(check(['ok', 'x'.repeat(101)]), /"patches"\[1\] is 101 characters/);
  assert.match(check(['\uc218\uc815']), /non-Latin/);
});

test('a patch commit needs a patch note for its skill', () => {
  const read = (sources: unknown) => (b: string) => (b === 'docs' ? JSON.stringify(sources) : undefined);
  const noted = read({ unslop: source({ patches: ['Shorten the description'] }) });
  const clean = read({ unslop: source() });
  assert.deepEqual(lintPatchRecord('patch(docs/unslop): shorten the description', noted), []);
  assert.deepEqual(lintPatchRecord('patch(docs/unslop)!: shorten the description (#12)', noted), []);
  assert.deepEqual(lintPatchRecord('feat(docs/unslop): add unslop', clean), []);
  assert.deepEqual(lintPatchRecord('sync(docs/unslop): upstream a -> b', clean), []);
  assert.match(lintPatchRecord('patch(docs/unslop): shorten it', clean).join(), /add a line to "patches" for "unslop"/);
  assert.match(lintPatchRecord('patch(docs/other): shorten it', noted).join(), /add a line to "patches" for "other"/);
  assert.match(lintPatchRecord('patch(data/csv): fix', noted).join(), /plugins\/data\/sources\.json does not exist/);
  assert.match(lintPatchRecord('patch(docs/unslop): fix', () => '{').join(), /is not valid JSON/);
});
