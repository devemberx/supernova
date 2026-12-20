import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { evaluate } from '../lint/guard.ts';
import { parsePrTemplate } from '../lint/rules.ts';

function shellCommand(command: unknown): string {
  if (Array.isArray(command)) {
    const parts = command.map(String);
    const shells = ['bash', 'sh', 'zsh', '/bin/bash', '/bin/sh', '/bin/zsh', '/usr/bin/bash'];
    if (parts.length >= 3 && shells.includes(parts[0]) && /^-l?c$/.test(parts[1])) return parts[2];
    return parts.join(' ');
  }
  return String(command ?? '');
}

function git(cwd: string, ...args: string[]): string | undefined {
  try {
    return execFileSync('git', ['-C', cwd, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return undefined;
  }
}

let raw = '';
try {
  raw = readFileSync(0, 'utf8');
  const input = JSON.parse(raw);
  const command = shellCommand(input?.tool_input?.command);
  const cwd: string = input?.cwd ?? process.cwd();
  const root = process.env.CLAUDE_PROJECT_DIR ?? git(cwd, 'rev-parse', '--show-toplevel') ?? cwd;
  const reason = evaluate(command, {
    cwd,
    root,
    template: parsePrTemplate(readFileSync(resolve(root, '.github/pull_request_template.md'), 'utf8')),
    readFile: (path) => {
      try {
        return readFileSync(path, 'utf8');
      } catch {
        return undefined;
      }
    },
    currentBranch: () => git(cwd, 'rev-parse', '--abbrev-ref', 'HEAD'),
    prFiles: (pr) => {
      try {
        return execFileSync('gh', ['pr', 'diff', ...(pr ? [pr] : []), '--name-only'], {
          cwd,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
          timeout: 20000,
        })
          .split('\n')
          .filter(Boolean);
      } catch {
        return undefined;
      }
    },
  });
  if (reason) {
    console.error(reason);
    process.exit(2);
  }
} catch (error) {
  if (/\b(git|gh)\b/.test(raw)) {
    console.error(`supernova guard could not check this command (${error}); git and gh are blocked until it can.`);
    process.exit(2);
  }
}
