import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { lintPluginTree } from './licenses.ts';

const sha = 'a'.repeat(40);

function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'supernova-'));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

const upstream = (license: string, commit = sha, summary: unknown = 'Cut AI tells from any writing.') =>
  JSON.stringify({ url: 'https://github.com/cursor/plugins', commit, path: 'pstack/skills/unslop', license, summary });

test('a complete skill passes', () => {
  const root = tree({
    'docs/skills/unslop/SKILL.md': '---\nname: unslop\n---',
    'docs/skills/unslop/UPSTREAM.json': upstream('MIT'),
    'docs/skills/unslop/LICENSE': 'MIT License',
  });
  assert.deepEqual(lintPluginTree(root), []);
});

test('an empty or missing tree passes', () => {
  assert.deepEqual(lintPluginTree(join(tmpdir(), 'does-not-exist-supernova')), []);
});

test('missing provenance, license file or disallowed license fails', () => {
  const root = tree({
    'docs/skills/a/SKILL.md': 'x',
    'docs/skills/b/SKILL.md': 'x',
    'docs/skills/b/UPSTREAM.json': upstream('GPL-3.0-only'),
    'docs/skills/b/LICENSE.md': 'GPL',
    'docs/skills/c/SKILL.md': 'x',
    'docs/skills/c/UPSTREAM.json': upstream('MIT', 'abc123'),
  });
  const issues = lintPluginTree(root).join('\n');
  assert.match(issues, /a has no UPSTREAM\.json/);
  assert.match(issues, /a has no LICENSE/);
  assert.match(issues, /GPL-3\.0-only" is not allowed/);
  assert.match(issues, /c\/UPSTREAM\.json: "commit" must be a full/);
  assert.match(issues, /c has no LICENSE/);
});

test('summary is one short English line', () => {
  const skill = (summary: unknown) => ({
    'docs/skills/x/SKILL.md': 'x',
    'docs/skills/x/UPSTREAM.json': upstream('MIT', sha, summary),
    'docs/skills/x/LICENSE': 'MIT License',
  });
  assert.deepEqual(lintPluginTree(tree(skill('x'.repeat(80)))), []);
  const missing = tree({
    'docs/skills/x/SKILL.md': 'x',
    'docs/skills/x/UPSTREAM.json': JSON.stringify({ url: 'https://github.com/cursor/plugins', commit: sha, license: 'MIT' }),
    'docs/skills/x/LICENSE': 'MIT License',
  });
  assert.match(lintPluginTree(missing).join('\n'), /"summary" must describe the skill/);
  assert.match(lintPluginTree(tree(skill(null))).join('\n'), /"summary" must describe the skill/);
  assert.match(lintPluginTree(tree(skill('  '))).join('\n'), /"summary" must describe the skill/);
  assert.match(lintPluginTree(tree(skill('x'.repeat(81)))).join('\n'), /81 characters; keep it within 80/);
  assert.match(lintPluginTree(tree(skill('one\ntwo'))).join('\n'), /must be one line/);
  assert.match(lintPluginTree(tree(skill('\ud55c\uad6d\uc5b4 \uc124\uba85'))).join('\n'), /non-Latin/);
});
