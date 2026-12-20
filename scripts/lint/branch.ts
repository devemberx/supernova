import { formatIssues, lintBranchName } from './rules.ts';

const issues = process.argv.slice(2).flatMap((name) => lintBranchName(name));
if (issues.length) {
  console.error(formatIssues('branch name', issues));
  process.exit(1);
}
