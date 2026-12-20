import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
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

const { values } = parseArgs({
  options: {
    title: { type: 'string' },
    'body-file': { type: 'string' },
    github: { type: 'boolean', default: false },
    template: { type: 'string', default: '.github/pull_request_template.md' },
    branch: { type: 'string' },
  },
});

const template = parsePrTemplate(readFileSync(values.template, 'utf8'));
const issues: Issue[] = [];
let title: string;
let body: string;
let branch: string | undefined;
let changedSkills: string[] = [];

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
  changedSkills = gh('api', '--paginate', `repos/${repo}/pulls/${pr}/files`, '--jq', '.[] | select(.status != "removed") | .filename')
    .split('\n')
    .map((f) => /^plugins\/[^/]+\/skills\/([^/]+)\/UPSTREAM\.json$/.exec(f)?.[1])
    .filter((x): x is string => !!x);
  for (const { sha, message } of messages) {
    const found = lintCommitMessage(message, { ci: true });
    issues.push(...found.map((i) => `commit ${sha.slice(0, 7)}: ${i}`));
  }
} else {
  title = values.title ?? '';
  body = values['body-file'] ? readFileSync(values['body-file'], 'utf8') : '';
  branch = values.branch;
}

if (branch === 'main') issues.push('pull requests must come from a feature branch, not main');
else if (branch !== undefined) issues.push(...lintBranchName(branch));

issues.push(...lintPrTitle(title), ...lintPrBody(body, template, { title, changedSkills }));
if (issues.length) {
  console.error(formatIssues('pull request', issues));
  process.exit(1);
}
console.log('✔ pull request title, body and commits OK');
