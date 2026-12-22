import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { lintPatchRecord, lintPluginTree, lintSkillReferences } from './sources.ts';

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
  [`skills/${name}/SKILL.md`]: `---\nname: ${name}\n---`,
  [`skills/${name}/LICENSE`]: 'MIT License',
});

const plugin = (sources: unknown, ...skills: string[]) =>
  tree({ ...Object.assign({}, ...skills.map(skill)), 'sources.json': JSON.stringify(sources) });

const issuesOf = (root: string) => lintPluginTree(root).join('\n');

test('a plugin whose skills all have sources passes', () => {
  const root = plugin({ unslop: source(), why: source({ patches: ['Use Claude Code tool names'] }) }, 'unslop', 'why');
  assert.deepEqual(lintPluginTree(root), []);
});

test('an empty or missing tree passes', () => {
  assert.deepEqual(lintPluginTree(join(tmpdir(), 'does-not-exist-supernova')), []);
  assert.deepEqual(lintPluginTree(tree({ '.claude-plugin/plugin.json': '{}' })), []);
});

test('a plugin with skills needs a sources file that lists exactly its skills', () => {
  assert.match(issuesOf(tree(skill('unslop'))), /^sources\.json is missing/);
  const root = plugin({ unslop: source(), gone: source() }, 'unslop', 'why');
  assert.match(issuesOf(root), /has no entry for "why"/);
  assert.match(issuesOf(root), /lists "gone", but skills\/gone does not exist/);
  assert.match(issuesOf(tree({ ...skill('x'), 'sources.json': '{' })), /is not valid JSON/);
  assert.match(issuesOf(tree({ ...skill('x'), 'sources.json': '[]' })), /must be an object keyed by skill name/);
});

test('every skill folder keeps SKILL.md and the upstream license file', () => {
  const root = tree({
    'skills/a/README.md': 'x',
    'sources.json': JSON.stringify({ a: source() }),
  });
  assert.match(issuesOf(root), /skills\/a has no SKILL\.md/);
  assert.match(issuesOf(root), /skills\/a has no LICENSE/);
});

test('source fields are checked', () => {
  const issues = issuesOf(
    plugin(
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
  const check = (summary: unknown) => issuesOf(plugin({ x: source({ summary }) }, 'x'));
  assert.equal(check('x'.repeat(80)), '');
  assert.match(check(undefined), /"summary" must be a non-empty line/);
  assert.match(check('  '), /"summary" must be a non-empty line/);
  assert.match(check('x'.repeat(81)), /81 characters; keep it within 80/);
  assert.match(check('one\ntwo'), /must be one line/);
  assert.match(check('\ud55c\uad6d\uc5b4 \uc124\uba85'), /non-Latin/);
});

test('patches is a list of short English lines, empty when the skill matches upstream', () => {
  const check = (patches: unknown) => issuesOf(plugin({ x: source({ patches }) }, 'x'));
  assert.equal(check([]), '');
  assert.equal(check(['Drop the superpowers: prefix', 'x'.repeat(100)]), '');
  assert.match(check(undefined), /"patches" must be a list/);
  assert.match(check('Drop the prefix'), /"patches" must be a list/);
  assert.match(check(['']), /"patches"\[0\] must be a non-empty line/);
  assert.match(check(['ok', 'x'.repeat(101)]), /"patches"\[1\] is 101 characters/);
  assert.match(check(['\uc218\uc815']), /non-Latin/);
});

test('a patch commit needs a patch note for its skill', () => {
  const read = (sources: unknown) => () => JSON.stringify(sources);
  const noted = read({ unslop: source({ patches: ['Shorten the description'] }) });
  const clean = read({ unslop: source() });
  assert.deepEqual(lintPatchRecord('patch(unslop): shorten the description', noted), []);
  assert.deepEqual(lintPatchRecord('patch(unslop)!: shorten the description (#12)', noted), []);
  assert.deepEqual(lintPatchRecord('feat(unslop): add unslop', clean), []);
  assert.deepEqual(lintPatchRecord('sync(unslop): upstream a -> b', clean), []);
  assert.match(lintPatchRecord('patch(unslop): shorten it', clean).join(), /add a line to "patches" for "unslop"/);
  assert.match(lintPatchRecord('patch(other): shorten it', noted).join(), /add a line to "patches" for "other"/);
  assert.match(lintPatchRecord('patch(csv): fix', () => undefined).join(), /sources\.json does not exist/);
  assert.match(lintPatchRecord('patch(unslop): fix', () => '{').join(), /is not valid JSON/);
});

const writer = (files: Record<string, string>) =>
  tree({
    '.claude-plugin/plugin.json': '{"name":"stardust"}',
    'skills/unslop/SKILL.md': '---\nname: unslop\ndisable-model-invocation: true\n---',
    'skills/tdd/SKILL.md': '---\nname: tdd\n---',
    'skills/tw/SKILL.md': '---\nname: tw\n---',
    ...files,
  });

const refsIn = (line: string) => lintSkillReferences(writer({ 'skills/tw/SKILL.md': line }));

test('a skill that names a manual-only skill links its SKILL.md', () => {
  for (const line of [
    'Apply the **unslop** skill.',
    'Run `/unslop` first.',
    'Use `unslop` here.',
    'Use the `stardust:unslop` skill.',
    'Apply the unslop skill.',
  ]) {
    assert.deepEqual(
      refsIn(line),
      ['skills/tw/SKILL.md:1 names the manual-only skill "unslop" without a link; link it as ../unslop/SKILL.md, since agents cannot load it by name'],
      line,
    );
  }
});

test('a skill may call an auto-invoked skill by name, with this plugin as the prefix', () => {
  for (const line of ['Use the **tdd** skill.', 'Use `tdd`.', 'Use the `stardust:tdd` skill.', 'Use [`superpowers:tdd`](../tdd/SKILL.md).']) {
    assert.deepEqual(refsIn(line), [], line);
  }
  assert.deepEqual(refsIn('Use the `superpowers:tdd` skill.'), [
    'skills/tw/SKILL.md:1 calls "tdd" as "superpowers:tdd"; write "stardust:tdd" or link ../tdd/SKILL.md',
  ]);
});

test('links, other words and unbundled skills pass the reference check', () => {
  for (const line of [
    'Apply the [**unslop**](../unslop/SKILL.md) skill.',
    'Run [`/unslop`](../unslop) first.',
    'Write unslopped prose.',
    'Use `unslop-extra` and superpowers:unslop-extra.',
    'Use the **grilling** skill.',
  ]) {
    assert.deepEqual(refsIn(line), [], line);
  }
  assert.deepEqual(lintSkillReferences(writer({ 'skills/unslop/SKILL.md': 'The **unslop** rules.' })), []);
});

test('a link from a nested file is relative to that file', () => {
  const nested = (line: string) => lintSkillReferences(writer({ 'skills/tw/references/style.md': line }));
  assert.deepEqual(nested('See [**unslop**](../../unslop/SKILL.md).'), []);
  assert.deepEqual(nested('See [**unslop**](../unslop/SKILL.md).'), [
    'skills/tw/references/style.md:1 names the manual-only skill "unslop" without a link; link it as ../../unslop/SKILL.md, since agents cannot load it by name',
  ]);
});

test('the plugin tree check includes the reference check', () => {
  const root = tree({
    'skills/unslop/SKILL.md': '---\ndisable-model-invocation: true\n---',
    'skills/unslop/LICENSE': 'MIT License',
    'skills/tw/SKILL.md': 'Apply the **unslop** skill.',
    'skills/tw/LICENSE': 'MIT License',
    'sources.json': JSON.stringify({ unslop: source(), tw: source() }),
  });
  assert.match(issuesOf(root), /skills\/tw\/SKILL\.md:1 names the manual-only skill "unslop" without a link/);
});
