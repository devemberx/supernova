import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { autoInvoke, listSkills } from '../lint/sources.ts';
import { PLUGIN_PATHS } from '../release/release.ts';

const root = resolve(import.meta.dirname, '../..');

function installPlugin(): string {
  const plugin = join(realpathSync(mkdtempSync(join(tmpdir(), 'supernova bootstrap & '))), 'stardust');
  for (const path of PLUGIN_PATHS) cpSync(join(root, path), join(plugin, path), { recursive: true });
  return plugin;
}

function runHook(plugin: string, env: Record<string, string> = {}): string {
  const manifest = JSON.parse(readFileSync(join(plugin, '.claude-plugin/plugin.json'), 'utf8'));
  const { hooks } = JSON.parse(readFileSync(join(plugin, manifest.hooks), 'utf8'));
  return execFileSync('sh', ['-c', hooks.SessionStart[0].hooks[0].command], {
    cwd: tmpdir(),
    encoding: 'utf8',
    env: { PATH: process.env.PATH ?? '', CLAUDE_PLUGIN_ROOT: plugin, ...env },
  });
}

test('the released plugin prints its context and its own skills folder', () => {
  const plugin = installPlugin();
  const lines = runHook(plugin).trimEnd().split('\n');
  assert.equal(lines[0], '# Using stardust skills');
  assert.equal(lines.at(-1), `The stardust skills folder is \`${plugin}/skills\`.`);
});

test('a missing context file does not fail the session start', () => {
  const plugin = installPlugin();
  rmSync(join(plugin, 'bootstrap/context.md'));
  assert.equal(runHook(plugin), '');
});

test('Copilot CLI, which reads the same manifest but not plain text, gets no output', () => {
  assert.equal(runHook(installPlugin(), { COPILOT_CLI: '1' }), '');
});

test('the context names every skill that agents load on their own, and no other', () => {
  const context = join(root, 'bootstrap/context.md');
  assert.ok(existsSync(context), 'bootstrap/context.md is missing');
  const named = [...readFileSync(context, 'utf8').matchAll(/`stardust:([a-z0-9-]+)`/g)].map((m) => m[1]);
  const auto = listSkills(root)
    .filter(({ dir }) => autoInvoke(readFileSync(join(dir, 'SKILL.md'), 'utf8')))
    .map(({ skill }) => skill);
  assert.deepEqual([...new Set(named)].sort(), auto.sort());
});
