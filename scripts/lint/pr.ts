import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  formatIssues,
  lintBranchName,
  lintCommitMessage,
  lintPrBody,
  lintPrTitle,
  parsePrTemplate,
  type Issue,
} from './rules.ts';
import { lintPatchRecord, sourcesLabel } from './sources.ts';

const { values } = parseArgs({
  options: {
    title: { type: 'string' },
    'body-file': { type: 'string' },
    github: { type: 'boolean', default: false },
    template: { type: 'string', default: '.github/pull_request_template.md' },
    branch: { type: 'string' },
    root: { type: 'string', default: '.' },
  },
});

const template = parsePrTemplate(readFileSync(values.template, 'utf8'));
const readBundleSources = (bundle: string) => {
  const file = join(values.root, sourcesLabel(bundle));
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
};
const issues: Issue[] = [];
let title: string;
let body: string;
let branch: string | undefined;

if (values.github) {
  const repo = process.env.REPO;
  const pr = process.env.PR_NUMBER;
  if (!repo || !pr) throw new Error('REPO and PR_NUMBER must be set with --github');
  const gh = (...a: string[]) => execFileSync('gh', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const view = JSON.parse(gh('pr', 'view', pr, '--repo', repo, '--json', 'title,body,headRefName'));
  ({ title, body } = view);
  branch = view.headRefName;
  const messages = gh(
    'api',
    '--paginate',
    `repos/${repo}/pulls/${pr}/commits`,
    '--jq',
    '.[] | select((.parents | length) == 1) | {sha, message: .commit.message} | @json',
  )
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { sha: string; message: string });
  for (const { sha, message } of messages) {
    const found = [
      ...lintCommitMessage(message, { ci: true }),
      ...lintPatchRecord(message.split('\n')[0], readBundleSources),
    ];
    issues.push(...found.map((i) => `commit ${sha.slice(0, 7)}: ${i}`));
  }
} else {
  title = values.title ?? '';
  body = values['body-file'] ? readFileSync(values['body-file'], 'utf8') : '';
  branch = values.branch;
}

if (branch === 'main') issues.push('pull requests must come from a feature branch, not main');
else if (branch !== undefined) issues.push(...lintBranchName(branch));

issues.push(...lintPrTitle(title), ...lintPrBody(body, template));
if (issues.length) {
  console.error(formatIssues('pull request', issues));
  process.exit(1);
}
console.log('✔ pull request title, body and commits OK');
