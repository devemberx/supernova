import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { protectedTarget } from '../lint/guard.ts';

function repoRoot(cwd: string): string {
  if (process.env.CLAUDE_PROJECT_DIR) return process.env.CLAUDE_PROJECT_DIR;
  return execFileSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
}

function patchPaths(patch: string): string[] {
  return [...patch.matchAll(/^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm)].map((m) => m[1].trim());
}

let raw = '';
try {
  raw = readFileSync(0, 'utf8');
  const input = JSON.parse(raw);
  const tool = String(input?.tool_name ?? '');
  const cwd: string = input?.cwd ?? process.cwd();
  const root = repoRoot(cwd);
  const toolInput = input?.tool_input ?? {};
  const paths =
    tool === 'apply_patch'
      ? patchPaths(String(toolInput.command ?? toolInput.input ?? toolInput.patch ?? ''))
      : [toolInput.file_path, toolInput.notebook_path, toolInput.path].filter((p): p is string => typeof p === 'string');
  const hit = paths.map((p) => protectedTarget(root, cwd, p)).find((h) => h !== undefined);
  if (hit) {
    const reason = `"${hit}" is part of the supernova format harness or git internals.`;
    if (tool === 'apply_patch') {
      console.error(`Blocked by the supernova guard: ${reason} Ask the user to make this change.`);
      process.exit(2);
    }
    console.log(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'ask',
          permissionDecisionReason: `${reason} Approve only if you asked for a harness change.`,
        },
      }),
    );
  }
} catch (error) {
  console.error(`supernova file guard could not check this edit (${error}); blocking to stay safe.`);
  process.exit(2);
}
