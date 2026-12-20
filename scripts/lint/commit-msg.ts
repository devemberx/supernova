import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { cleanCommitMessage, formatIssues, lintCommitMessage } from './rules.ts';
import { lintPatchRecord, sourcesLabel } from './sources.ts';

const git = (...a: string[]) => execFileSync('git', a, { encoding: 'utf8' });

function readAt(rev: string): (bundle: string) => string | undefined {
  return (bundle) => {
    try {
      return execFileSync('git', ['show', `${rev}:${sourcesLabel(bundle)}`], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
    } catch {
      return undefined;
    }
  };
}

function headerOf(message: string): string {
  return cleanCommitMessage(message).split('\n')[0] ?? '';
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { range: { type: 'string' }, main: { type: 'boolean', default: false } },
});

let failed = false;

if (values.range) {
  const shas = git('rev-list', '--reverse', '--no-merges', values.range).split('\n').filter(Boolean);
  for (const sha of shas) {
    const message = git('log', '-1', '--format=%B', sha);
    const issues = [
      ...lintCommitMessage(message, { ci: true, onMain: values.main }),
      ...lintPatchRecord(headerOf(message), readAt(sha)),
    ];
    if (issues.length) {
      failed = true;
      console.error(formatIssues(`commit ${sha.slice(0, 7)}`, issues));
    }
  }
  if (!failed) console.log(`✔ ${shas.length} commit message(s) OK`);
} else if (positionals[0]) {
  let merging = false;
  try {
    git('rev-parse', '-q', '--verify', 'MERGE_HEAD');
    merging = true;
  } catch {
    merging = false;
  }
  const raw = readFileSync(positionals[0], 'utf8');
  const issues = lintCommitMessage(raw, { stripComments: process.env.GIT_EDITOR !== ':', merging });
  if (!merging) issues.push(...lintPatchRecord(headerOf(raw), readAt('')));
  if (issues.length) {
    failed = true;
    console.error(formatIssues('commit message', issues));
    console.error('\nYour message was kept in .git/COMMIT_EDITMSG; fix it and commit again.');
  }
} else {
  console.error('usage: commit-msg.ts <message-file> | --range <base>..<head> [--main]');
  process.exit(64);
}
process.exit(failed ? 1 : 0);
