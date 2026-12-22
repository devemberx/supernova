import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALLOWED_LICENSES, findNonLatin, type Issue } from './rules.ts';
import { PLUGIN_MANIFEST } from './manifests.ts';

export const SOURCES_FILE = 'sources.json';
export const SKILLS_DIR = 'skills';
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
  skill: string;
  dir: string;
}

const SOURCE_KEYS = ['url', 'commit', 'path', 'license', 'summary', 'patches'];
const LICENSE_FILE_RE = /^(LICEN[CS]E|COPYING)(\.(md|txt))?$/i;
const PATCH_HEADER_RE = /^patch\((?<skill>[a-z0-9]+(?:-[a-z0-9]+)*)\)!?: /;

function dirs(path: string): string[] {
  if (!existsSync(path)) return [];
  return readdirSync(path).filter((n) => !n.startsWith('.') && statSync(join(path, n)).isDirectory());
}

export function listSkills(root: string): SkillDir[] {
  return dirs(join(root, SKILLS_DIR)).map((skill) => ({ skill, dir: join(root, SKILLS_DIR, skill) }));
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

export function readSources(root: string): Record<string, Source> {
  const file = join(root, SOURCES_FILE);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
}

function markdownFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return markdownFiles(path);
    return name.endsWith('.md') ? [path] : [];
  });
}

const FRONT_MATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---/;
const MANUAL_ONLY_RE = /^disable-model-invocation:\s*["']?true["']?\s*(#.*)?$/m;

export function autoInvoke(skillMd: string): boolean {
  const front = FRONT_MATTER_RE.exec(skillMd)?.[1] ?? '';
  return !MANUAL_ONLY_RE.test(front);
}

function pluginName(root: string): string | undefined {
  const file = join(root, PLUGIN_MANIFEST);
  if (!existsSync(file)) return undefined;
  try {
    const { name } = JSON.parse(readFileSync(file, 'utf8'));
    return typeof name === 'string' ? name : undefined;
  } catch {
    return undefined;
  }
}

function referencePattern(skill: string): RegExp {
  const name = skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(
    `\\*\\*${name}\\*\\*|\`/?${name}\`|(?<![\\w/.-])([a-z0-9-]+):${name}(?![\\w-])|\\bthe ${name} skill\\b`,
    'gi',
  );
}

export function lintSkillReferences(root: string): Issue[] {
  const skills = listSkills(root).map((s) => {
    const md = join(s.dir, 'SKILL.md');
    return { ...s, manual: existsSync(md) && !autoInvoke(readFileSync(md, 'utf8')), pattern: referencePattern(s.skill) };
  });
  const plugin = pluginName(root);
  const issues: Issue[] = [];
  for (const { skill, dir } of skills) {
    for (const file of markdownFiles(dir)) {
      const where = `${SKILLS_DIR}/${skill}/${relative(dir, file).split(sep).join('/')}`;
      readFileSync(file, 'utf8')
        .split(/\r?\n/)
        .forEach((line, i) => {
          for (const other of skills) {
            if (other.skill === skill) continue;
            const refs = [...line.matchAll(other.pattern)];
            if (!refs.length) continue;
            const target = relative(dirname(file), other.dir).split(sep).join('/');
            if (line.includes(`(${target}/`) || line.includes(`(${target})`)) continue;
            const at = `${where}:${i + 1}`;
            if (other.manual) {
              issues.push(
                `${at} names the manual-only skill "${other.skill}" without a link; ` +
                  `link it as ${target}/SKILL.md, since agents cannot load it by name`,
              );
              continue;
            }
            const prefix = refs.map((m) => m[1]).find((p) => p !== undefined && p !== plugin);
            if (prefix !== undefined) {
              issues.push(
                `${at} calls "${other.skill}" as "${prefix}:${other.skill}"; ` +
                  `write "${plugin ?? '<plugin>'}:${other.skill}" or link ${target}/SKILL.md`,
              );
            }
          }
        });
    }
  }
  return issues;
}

export function lintPluginTree(root: string): Issue[] {
  const issues: Issue[] = [];
  const skills = listSkills(root).map((s) => s.skill);
  const file = join(root, SOURCES_FILE);
  let sources: Record<string, unknown> = {};
  if (existsSync(file)) {
    const parsed = parseSources(readFileSync(file, 'utf8'), SOURCES_FILE);
    sources = parsed.sources;
    issues.push(...parsed.issues);
  } else if (skills.length) {
    issues.push(`${SOURCES_FILE} is missing; record the source of every skill there`);
  }
  for (const skill of skills) {
    const where = `${SKILLS_DIR}/${skill}`;
    const files = readdirSync(join(root, SKILLS_DIR, skill));
    if (!files.includes('SKILL.md')) issues.push(`${where} has no SKILL.md`);
    if (!files.some((f) => LICENSE_FILE_RE.test(f))) issues.push(`${where} has no LICENSE file from upstream`);
    if (Object.hasOwn(sources, skill)) issues.push(...lintSource(sources[skill], `${SOURCES_FILE} "${skill}"`));
    else if (existsSync(file)) issues.push(`${SOURCES_FILE} has no entry for "${skill}"`);
  }
  for (const name of Object.keys(sources)) {
    if (!skills.includes(name)) issues.push(`${SOURCES_FILE} lists "${name}", but ${SKILLS_DIR}/${name} does not exist`);
  }
  issues.push(...lintSkillReferences(root));
  return issues;
}

export function lintPatchRecord(header: string, readSourcesFile: () => string | undefined): Issue[] {
  const m = PATCH_HEADER_RE.exec(header.trim());
  if (!m?.groups) return [];
  const { skill } = m.groups;
  const fix = `add a line to "patches" for "${skill}" in ${SOURCES_FILE} that says what changed`;
  const raw = readSourcesFile();
  if (raw === undefined) return [`${SOURCES_FILE} does not exist; ${fix}`];
  const { sources, issues } = parseSources(raw, SOURCES_FILE);
  if (issues.length) return issues;
  const entry = sources[skill];
  if (!isRecord(entry) || !Array.isArray(entry.patches) || entry.patches.length === 0) {
    return [`a patch commit changes the upstream skill, so ${fix}`];
  }
  return [];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = process.argv[2] ?? '.';
  const issues = lintPluginTree(root);
  if (issues.length) {
    console.error(['✖ vendored skills fail the source, license, or skill reference checks:', ...issues.map((i) => `  - ${i}`)].join('\n'));
    process.exit(1);
  }
  console.log(`✔ every skill in ${join(root, SKILLS_DIR)} has an allowed license, a pinned source, and skill references that agents can follow`);
}
