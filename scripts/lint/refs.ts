import { parseArgs } from 'node:util';
import { formatIssues, lintBranchName, lintTagName } from './rules.ts';

const { values } = parseArgs({
  options: {
    branch: { type: 'string', multiple: true, default: [] },
    tag: { type: 'string', multiple: true, default: [] },
  },
});

const issues = [...values.branch.flatMap((b) => lintBranchName(b)), ...values.tag.flatMap((t) => lintTagName(t))];
if (issues.length) {
  console.error(formatIssues('push', issues));
  process.exit(1);
}
