import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALLOWED_LICENSES, findNonLatin, type Issue } from './rules.ts';

export interface Upstream {
  url: string;
  commit: string;
  path?: string;
  license: string;
  summary: string;
}

export interface SkillDir {
  bundle: string;
  skill: string;
  dir: string;
}

export const MAX_SKILL_SUMMARY_LENGTH = 80;

const LICENSE_FILE_RE = /^(LICEN[CS]E|COPYING)(\.(md|txt))?$/i;

function dirs(path: string): string[] {
  if (!existsSync(path)) return [];
  return readdirSync(path).filter((n) => !n.startsWith('.') && statSync(join(path, n)).isDirectory());
}

export function listSkills(root: string): SkillDir[] {
  return dirs(root).flatMap((bundle) =>
    dirs(join(root, bundle, 'skills')).map((skill) => ({ bundle, skill, dir: join(root, bundle, 'skills', skill) })),
  );
}

function lintSummary(summary: unknown, where: string): Issue[] {
  const label = `${where}/UPSTREAM.json: "summary"`;
  if (typeof summary !== 'string' || !summary.trim()) return [`${label} must describe the skill in one line`];
  const issues: Issue[] = [];
  if (/[\r\n]/.test(summary)) issues.push(`${label} must be one line`);
  if (summary.length > MAX_SKILL_SUMMARY_LENGTH) {
    issues.push(`${label} is ${summary.length} characters; keep it within ${MAX_SKILL_SUMMARY_LENGTH}`);
  }
  issues.push(...findNonLatin(summary, label));
  return issues;
}

export function lintUpstream(raw: string, where: string): Issue[] {
  let data: Partial<Upstream>;
  try {
    data = JSON.parse(raw);
  } catch {
    return [`${where}/UPSTREAM.json is not valid JSON`];
  }
  const issues: Issue[] = [];
  if (typeof data.url !== 'string' || !/^https:\/\/\S+$/.test(data.url)) {
    issues.push(`${where}/UPSTREAM.json: "url" must be an https URL`);
  }
  if (typeof data.commit !== 'string' || !/^([0-9a-f]{40}|[0-9a-f]{64})$/.test(data.commit)) {
    issues.push(`${where}/UPSTREAM.json: "commit" must be a full 40- or 64-character sha`);
  }
  if (typeof data.license !== 'string' || !ALLOWED_LICENSES.includes(data.license)) {
    issues.push(
      `${where}/UPSTREAM.json: license "${data.license}" is not allowed; use one of ${ALLOWED_LICENSES.join(', ')}`,
    );
  }
  issues.push(...lintSummary(data.summary, where));
  return issues;
}

export function lintPluginTree(root: string): Issue[] {
  const issues: Issue[] = [];
  for (const { bundle, skill, dir } of listSkills(root)) {
    const where = `plugins/${bundle}/skills/${skill}`;
    const files = readdirSync(dir);
    if (!files.includes('SKILL.md')) issues.push(`${where} has no SKILL.md`);
    if (!files.includes('UPSTREAM.json')) {
      issues.push(`${where} has no UPSTREAM.json recording its source and license`);
    } else {
      issues.push(...lintUpstream(readFileSync(join(dir, 'UPSTREAM.json'), 'utf8'), where));
    }
    if (!files.some((f) => LICENSE_FILE_RE.test(f))) issues.push(`${where} has no LICENSE file from upstream`);
  }
  return issues;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = process.argv[2] ?? 'plugins';
  const issues = lintPluginTree(root);
  if (issues.length) {
    console.error(['✖ vendored skills are missing provenance or license data:', ...issues.map((i) => `  - ${i}`)].join('\n'));
    process.exit(1);
  }
  console.log(`✔ every skill under ${root} has an allowed license and a pinned upstream`);
}
