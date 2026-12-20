import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { lintPluginTree, listSkills, readSources, type Source } from './sources.ts';
import { normalizeNewlines } from './rules.ts';

export interface CatalogEntry {
  bundle: string;
  skill: string;
  source: Source;
  autoInvoke: boolean;
}

interface Repo {
  name: string;
  href: string;
  github: boolean;
}

const GITHUB_REPO_RE = /^https:\/\/github\.com\/([^/\s]+\/[^/\s]+)$/;
const FRONT_MATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---/;
const MANUAL_ONLY_RE = /^disable-model-invocation:\s*["']?true["']?\s*(#.*)?$/m;

const HEADER = [
  '# Skill catalog',
  '',
  'Every skill in supernova, grouped by the repository it comes from.',
  '`npm run catalog` generates this file from `plugins/`. Do not edit it by hand.',
  '',
  'Auto-invoke `no` means that the skill sets `disable-model-invocation: true`. An agent that supports this field does not load the skill on its own, so you invoke it yourself.',
];

export function autoInvoke(skillMd: string): boolean {
  const front = FRONT_MATTER_RE.exec(skillMd)?.[1] ?? '';
  return !MANUAL_ONLY_RE.test(front);
}

export function readCatalog(pluginsRoot: string): CatalogEntry[] {
  const sources = new Map<string, Record<string, Source>>();
  return listSkills(pluginsRoot).map(({ bundle, skill, dir }) => {
    if (!sources.has(bundle)) sources.set(bundle, readSources(pluginsRoot, bundle));
    return {
      bundle,
      skill,
      source: sources.get(bundle)![skill],
      autoInvoke: autoInvoke(readFileSync(join(dir, 'SKILL.md'), 'utf8')),
    };
  });
}

function repoOf(url: string): Repo {
  const href = url.replace(/\/+$/, '').replace(/\.git$/, '');
  const gh = GITHUB_REPO_RE.exec(href);
  return { name: gh ? gh[1] : href.replace(/^https:\/\//, ''), href, github: gh !== null };
}

function byText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function cell(text: string): string {
  return text.replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|');
}

function skillCell(entry: CatalogEntry, repo: Repo): string {
  if (!repo.github) return cell(entry.skill);
  const path = (entry.source.path ?? '').replace(/^\/+|\/+$/g, '');
  return `[${cell(entry.skill)}](${repo.href}/tree/${entry.source.commit}${path ? `/${path}` : ''})`;
}

function row(entry: CatalogEntry, repo: Repo): string {
  return [
    skillCell(entry, repo),
    cell(entry.source.summary),
    entry.bundle,
    `\`${entry.source.commit.slice(0, 7)}\``,
    entry.autoInvoke ? 'yes' : 'no',
    entry.source.patches.length ? entry.source.patches.map(cell).join('<br>') : 'none',
    entry.source.license,
  ].reduce((line, value) => `${line} ${value} |`, '|');
}

export function renderCatalog(entries: CatalogEntry[]): string {
  if (entries.length === 0) return [...HEADER, '', 'No skills yet.', ''].join('\n');
  const groups = new Map<string, { repo: Repo; entries: CatalogEntry[] }>();
  for (const entry of entries) {
    const repo = repoOf(entry.source.url);
    const group = groups.get(repo.name) ?? { repo, entries: [] };
    group.entries.push(entry);
    groups.set(repo.name, group);
  }
  const lines = [...HEADER];
  for (const name of [...groups.keys()].sort(byText)) {
    const { repo, entries: rows } = groups.get(name)!;
    lines.push(
      '',
      `## [${name}](${repo.href})`,
      '',
      '| Skill | Summary | Bundle | Commit | Auto-invoke | Local patches | License |',
      '|---|---|---|---|---|---|---|',
    );
    rows.sort((a, b) => byText(a.skill, b.skill) || byText(a.bundle, b.bundle));
    lines.push(...rows.map((entry) => row(entry, repo)));
  }
  return `${lines.join('\n')}\n`;
}

function run(): void {
  const { values } = parseArgs({
    options: { root: { type: 'string', default: '.' }, check: { type: 'boolean', default: false } },
  });
  const plugins = join(values.root, 'plugins');
  const target = join(values.root, 'CATALOG.md');
  const issues = lintPluginTree(plugins);
  if (issues.length) {
    console.error(['✖ cannot build CATALOG.md until these skills are fixed:', ...issues.map((i) => `  - ${i}`)].join('\n'));
    process.exit(1);
  }
  const next = renderCatalog(readCatalog(plugins));
  if (!values.check) {
    writeFileSync(target, next);
    console.log(`✔ wrote ${target}`);
    return;
  }
  const current = existsSync(target) ? normalizeNewlines(readFileSync(target, 'utf8')) : undefined;
  if (current !== next) {
    console.error('✖ CATALOG.md does not match plugins/. Run `npm run catalog` and commit the result.');
    process.exit(1);
  }
  console.log('✔ CATALOG.md matches plugins/');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run();
