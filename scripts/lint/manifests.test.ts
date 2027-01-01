import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { lintManifest, renderManifests, staleManifests, writeManifests, type PluginManifest } from './manifests.ts';

const manifest: PluginManifest = {
  name: 'stardust',
  version: '1.2.3',
  description: 'Useful skills.',
  author: { name: 'devemberx' },
  homepage: 'https://github.com/devemberx/supernova',
  repository: 'https://github.com/devemberx/supernova',
};

const parsed = (path: string) => JSON.parse(renderManifests(manifest)[path]);

test('a complete manifest passes', () => {
  assert.deepEqual(lintManifest(manifest), []);
});

test('manifest fields are checked', () => {
  const issues = lintManifest({ ...manifest, name: 'Star Dust', version: '1.2', description: ' ', homepage: 'http://x', author: {} }).join('\n');
  assert.match(issues, /"name" must be kebab-case/);
  assert.match(issues, /"version" must be a semantic version/);
  assert.match(issues, /"description" must be a non-empty string/);
  assert.match(issues, /"author.name" is required/);
  assert.match(issues, /"homepage" must be an https URL/);
  assert.match(lintManifest({ ...manifest, description: '\uc2a4\ud0ac' }).join(), /non-Latin/);
  assert.match(lintManifest([]).join(), /must be a JSON object/);
});

test('every agent gets the same name, and versioned manifests get the same version', () => {
  for (const path of ['.codex-plugin/plugin.json', '.antigravity-plugin/plugin.json', '.cursor-plugin/plugin.json']) {
    assert.equal(parsed(path).name, 'stardust', path);
    assert.equal(parsed(path).version, '1.2.3', path);
    assert.equal(parsed(path).description, 'Useful skills.', path);
  }
  assert.equal(parsed('.codex-plugin/plugin.json').skills, './skills/');
  assert.equal(parsed('.cursor-plugin/plugin.json').skills, undefined);
});

test('only Codex shares the hooks file that the Claude manifest names', () => {
  const rendered = renderManifests({ ...manifest, hooks: './bootstrap/hooks.json' });
  assert.equal(JSON.parse(rendered['.codex-plugin/plugin.json']).hooks, './bootstrap/hooks.json');
  assert.equal(JSON.parse(rendered['.antigravity-plugin/plugin.json']).hooks, undefined);
  assert.equal(JSON.parse(rendered['.cursor-plugin/plugin.json']).hooks, undefined);
});

test('the hooks field is optional but must be a relative JSON path', () => {
  assert.deepEqual(lintManifest({ ...manifest, hooks: './bootstrap/hooks.json' }), []);
  for (const hooks of ['bootstrap/hooks.json', './../hooks.json', './bootstrap', {}]) {
    assert.match(lintManifest({ ...manifest, hooks }).join(), /"hooks" must be a path/, JSON.stringify(hooks));
  }
});

test('the Cursor manifest keeps only the author fields that Cursor accepts', () => {
  const cursor = JSON.parse(renderManifests({ ...manifest, author: { name: 'devemberx', url: 'https://github.com/devemberx' } })['.cursor-plugin/plugin.json']);
  assert.deepEqual(cursor.author, { name: 'devemberx' });
});

test('both marketplaces point at the repo root', () => {
  const claude = parsed('.claude-plugin/marketplace.json');
  assert.equal(claude.name, 'supernova');
  assert.deepEqual(claude.owner, { name: 'devemberx' });
  assert.deepEqual(claude.metadata, { description: 'Useful skills.' });
  assert.deepEqual(claude.plugins, [{ name: 'stardust', source: './', description: 'Useful skills.' }]);
  const codex = parsed('.agents/plugins/marketplace.json');
  assert.equal(codex.name, 'supernova');
  assert.equal(codex.plugins[0].name, 'stardust');
  assert.deepEqual(codex.plugins[0].source, { source: 'local', path: './' });
  assert.equal(codex.plugins[0].policy.installation, 'AVAILABLE');
});

test('check mode lists missing and outdated files until they are written', () => {
  const root = mkdtempSync(join(tmpdir(), 'supernova-manifests-'));
  assert.equal(staleManifests(root, manifest).length, 5);
  writeManifests(root, manifest);
  assert.deepEqual(staleManifests(root, manifest), []);
  const file = join(root, '.codex-plugin/plugin.json');
  writeFileSync(file, readFileSync(file, 'utf8').replace('1.2.3', '1.2.2'));
  assert.deepEqual(staleManifests(root, manifest), ['.codex-plugin/plugin.json']);
  assert.deepEqual(staleManifests(root, { ...manifest, version: '2.0.0' }).length, 3);
});
