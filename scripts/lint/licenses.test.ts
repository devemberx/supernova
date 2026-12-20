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

const upstream = (license: string, commit = sha) =>
  JSON.stringify({ url: 'https://github.com/cursor/plugins', commit, path: 'pstack/skills/unslop', license });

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
