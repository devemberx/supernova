import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALLOWED_LICENSES, findNonLatin, type Issue } from './rules.ts';

export const SOURCES_FILE = 'sources.json';
export const MAX_SKILL_SUMMARY_LENGTH = 80;
export const MAX_PATCH_NOTE_LENGTH = 100;

export interface Source {
  url: string;
  commit: string;
  path?: string;
  license: string;
  summary: string;
  patches: string[];
}

export interface SkillDir {
  bundle: string;
  skill: string;
  dir: string;
}

const SOURCE_KEYS = ['url', 'commit', 'path', 'license', 'summary', 'patches'];
const LICENSE_FILE_RE = /^(LICEN[CS]E|COPYING)(\.(md|txt))?$/i;
const PATCH_HEADER_RE = /^patch\((?<bundle>[a-z0-9-]+)\/(?<skill>[a-z0-9-]+)\)!?: /;

function dirs(path: string): string[] {
  if (!existsSync(path)) return [];
  return readdirSync(path).filter((n) => !n.startsWith('.') && statSync(join(path, n)).isDirectory());
}

export function listSkills(root: string): SkillDir[] {
  return dirs(root).flatMap((bundle) =>
    dirs(join(root, bundle, 'skills')).map((skill) => ({ bundle, skill, dir: join(root, bundle, 'skills', skill) })),
  );
}

export function sourcesLabel(bundle: string): string {
  return `plugins/${bundle}/${SOURCES_FILE}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseSources(raw: string, label: string): { sources: Record<string, unknown>; issues: Issue[] } {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { sources: {}, issues: [`${label} is not valid JSON`] };
  }
  if (!isRecord(data)) return { sources: {}, issues: [`${label} must be an object keyed by skill name`] };
  return { sources: data, issues: [] };
}

function lintLine(text: unknown, label: string, max: number): Issue[] {
  if (typeof text !== 'string' || !text.trim()) return [`${label} must be a non-empty line`];
  const issues: Issue[] = [];
  if (/[\r\n]/.test(text)) issues.push(`${label} must be one line`);
  if (text.length > max) issues.push(`${label} is ${text.length} characters; keep it within ${max}`);
  issues.push(...findNonLatin(text, label));
  return issues;
}

export function lintSource(entry: unknown, label: string): Issue[] {
  if (!isRecord(entry)) return [`${label} must be an object`];
  const issues: Issue[] = [];
  for (const key of Object.keys(entry)) {
    if (!SOURCE_KEYS.includes(key)) issues.push(`${label} has an unknown field "${key}"; use ${SOURCE_KEYS.join(', ')}`);
  }
  if (typeof entry.url !== 'string' || !/^https:\/\/\S+$/.test(entry.url)) {
    issues.push(`${label}: "url" must be an https URL`);
  }
  if (typeof entry.commit !== 'string' || !/^([0-9a-f]{40}|[0-9a-f]{64})$/.test(entry.commit)) {
    issues.push(`${label}: "commit" must be a full 40- or 64-character sha`);
  }
  if (entry.path !== undefined && typeof entry.path !== 'string') issues.push(`${label}: "path" must be a string`);
  if (typeof entry.license !== 'string' || !ALLOWED_LICENSES.includes(entry.license)) {
    issues.push(`${label}: license "${entry.license}" is not allowed; use one of ${ALLOWED_LICENSES.join(', ')}`);
  }
  issues.push(...lintLine(entry.summary, `${label}: "summary"`, MAX_SKILL_SUMMARY_LENGTH));
  if (!Array.isArray(entry.patches)) {
    issues.push(`${label}: "patches" must be a list of the local changes, or [] when the skill matches upstream`);
  } else {
    entry.patches.forEach((note, i) =>
      issues.push(...lintLine(note, `${label}: "patches"[${i}]`, MAX_PATCH_NOTE_LENGTH)),
    );
  }
  return issues;
}

export function readSources(root: string, bundle: string): Record<string, Source> {
  return JSON.parse(readFileSync(join(root, bundle, SOURCES_FILE), 'utf8'));
}

export function lintPluginTree(root: string): Issue[] {
  const issues: Issue[] = [];
  for (const bundle of dirs(root)) {
    const label = sourcesLabel(bundle);
    const skills = dirs(join(root, bundle, 'skills'));
    const file = join(root, bundle, SOURCES_FILE);
    let sources: Record<string, unknown> = {};
    if (existsSync(file)) {
      const parsed = parseSources(readFileSync(file, 'utf8'), label);
      sources = parsed.sources;
      issues.push(...parsed.issues);
    } else if (skills.length) {
      issues.push(`${label} is missing; record the source of every skill in the bundle there`);
    }
    for (const skill of skills) {
      const where = `plugins/${bundle}/skills/${skill}`;
      const files = readdirSync(join(root, bundle, 'skills', skill));
      if (!files.includes('SKILL.md')) issues.push(`${where} has no SKILL.md`);
      if (!files.some((f) => LICENSE_FILE_RE.test(f))) issues.push(`${where} has no LICENSE file from upstream`);
      if (Object.hasOwn(sources, skill)) issues.push(...lintSource(sources[skill], `${label} "${skill}"`));
      else if (existsSync(file)) issues.push(`${label} has no entry for "${skill}"`);
    }
    for (const name of Object.keys(sources)) {
      if (!skills.includes(name)) issues.push(`${label} lists "${name}", but plugins/${bundle}/skills/${name} does not exist`);
    }
  }
  return issues;
}

export function lintPatchRecord(header: string, readBundleSources: (bundle: string) => string | undefined): Issue[] {
  const m = PATCH_HEADER_RE.exec(header.trim());
  if (!m?.groups) return [];
  const { bundle, skill } = m.groups;
  const label = sourcesLabel(bundle);
  const fix = `add a line to "patches" for "${skill}" in ${label} that says what changed`;
  const raw = readBundleSources(bundle);
  if (raw === undefined) return [`${label} does not exist; ${fix}`];
  const { sources, issues } = parseSources(raw, label);
  if (issues.length) return issues;
  const entry = sources[skill];
  if (!isRecord(entry) || !Array.isArray(entry.patches) || entry.patches.length === 0) {
    return [`a patch commit changes the upstream skill, so ${fix}`];
  }
  return [];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = process.argv[2] ?? 'plugins';
  const issues = lintPluginTree(root);
  if (issues.length) {
    console.error(['✖ vendored skills are missing source or license data:', ...issues.map((i) => `  - ${i}`)].join('\n'));
    process.exit(1);
  }
  console.log(`✔ every skill under ${root} has an allowed license and a pinned source`);
}
