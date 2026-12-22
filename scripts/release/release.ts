import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { PLUGIN_MANIFEST } from '../lint/manifests.ts';
import { findNonLatin, headerType, RELEASE_TAG_RE, type Issue } from '../lint/rules.ts';

export type Bump = 'major' | 'minor' | 'patch';

export interface Commit {
  sha: string;
  subject: string;
}

export interface ParsedTag {
  plugin: string;
  version: string;
}

export const PLUGIN_PATHS = [
  'skills',
  'sources.json',
  '.claude-plugin',
  '.codex-plugin',
  '.agents',
  '.antigravity-plugin',
  '.cursor-plugin',
  'gemini-extension.json',
];

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;
const HEADER_RE = /^(?<type>[a-z]+)(?:\((?<scope>[^)]*)\))?(?<breaking>!)?: (?<subject>.*)$/;

const SECTIONS: { title: string; types: string[] }[] = [
  { title: 'Breaking changes', types: [] },
  { title: 'Added', types: ['feat'] },
  { title: 'Removed', types: ['remove'] },
  { title: 'Upstream sync', types: ['sync'] },
  { title: 'Local patches', types: ['patch'] },
  { title: 'Fixed', types: ['fix'] },
];

export function parseTag(tag: string): ParsedTag | undefined {
  if (!RELEASE_TAG_RE.test(tag)) return undefined;
  const at = tag.lastIndexOf('@v');
  return { plugin: tag.slice(0, at), version: tag.slice(at + 2) };
}

export function compareVersions(a: string, b: string): number {
  const pa = SEMVER_RE.exec(a);
  const pb = SEMVER_RE.exec(b);
  if (!pa || !pb) throw new Error(`not a semantic version: ${pa ? b : a}`);
  for (let i = 1; i <= 3; i++) {
    const d = Number(pa[i]) - Number(pb[i]);
    if (d !== 0) return d;
  }
  if (pa[4] === pb[4]) return 0;
  if (pa[4] === undefined) return 1;
  if (pb[4] === undefined) return -1;
  return pa[4] < pb[4] ? -1 : 1;
}

export function bumpOf(previous: string, next: string): Bump | undefined {
  const [a, b] = [SEMVER_RE.exec(previous)!, SEMVER_RE.exec(next)!];
  if (Number(b[1]) > Number(a[1])) return 'major';
  if (Number(b[1]) === Number(a[1]) && Number(b[2]) > Number(a[2])) return 'minor';
  if (Number(b[1]) === Number(a[1]) && Number(b[2]) === Number(a[2]) && compareVersions(next, previous) > 0) {
    return 'patch';
  }
  return undefined;
}

function isBreaking(subject: string): boolean {
  const m = HEADER_RE.exec(subject);
  return m?.groups?.type === 'remove' || m?.groups?.breaking === '!';
}

export function requiredBump(commits: Commit[]): Bump {
  if (commits.some((c) => isBreaking(c.subject))) return 'major';
  if (commits.some((c) => headerType(c.subject) === 'feat')) return 'minor';
  return 'patch';
}

const RANK: Record<Bump, number> = { patch: 0, minor: 1, major: 2 };

export function verifyRelease(opts: {
  tag: string;
  manifestName?: string;
  manifestVersion: string | undefined;
  previousVersion: string | undefined;
  commits: Commit[];
  onMain: boolean;
}): Issue[] {
  const parsed = parseTag(opts.tag);
  if (!parsed) return [`tag "${opts.tag}" must look like "<plugin>@v1.2.3"`];
  const issues: Issue[] = [];
  if (!opts.onMain) issues.push(`tag "${opts.tag}" must point at a commit on main`);
  if (opts.manifestName !== undefined && opts.manifestName !== parsed.plugin) {
    issues.push(`tag "${opts.tag}" names "${parsed.plugin}", but ${PLUGIN_MANIFEST} names "${opts.manifestName}"`);
  }
  if (opts.manifestVersion === undefined) {
    issues.push(`${PLUGIN_MANIFEST} is missing or has no "version"`);
  } else if (opts.manifestVersion !== parsed.version) {
    issues.push(`plugin.json version is "${opts.manifestVersion}" but the tag says "${parsed.version}"`);
  }
  if (opts.previousVersion !== undefined) {
    const bump = bumpOf(opts.previousVersion, parsed.version);
    if (bump === undefined) {
      issues.push(`version ${parsed.version} must be greater than the previous release ${opts.previousVersion}`);
    } else {
      const needed = requiredBump(opts.commits);
      if (RANK[bump] < RANK[needed]) {
        issues.push(`changes since ${opts.previousVersion} need a ${needed} bump, but ${parsed.version} is a ${bump} bump`);
      }
    }
    if (opts.commits.length === 0) issues.push(`nothing in the plugin changed since ${opts.previousVersion}`);
  }
  return issues;
}

export function releaseNotes(tag: string, previousTag: string | undefined, commits: Commit[], repo?: string): string {
  const parsed = parseTag(tag)!;
  const groups = SECTIONS.map((s) => ({ ...s, lines: [] as string[] }));
  for (const c of commits) {
    const m = HEADER_RE.exec(c.subject);
    if (!m?.groups) continue;
    const scope = m.groups.scope;
    const line = `- ${scope ? `**${scope}**: ` : ''}${m.groups.subject} (${c.sha.slice(0, 7)})`;
    if (isBreaking(c.subject)) groups[0].lines.push(line);
    const group = groups.find((g) => g.types.includes(m.groups!.type));
    if (group) group.lines.push(line);
  }
  const body = groups
    .filter((g) => g.lines.length)
    .map((g) => `### ${g.title}\n\n${g.lines.join('\n')}`)
    .join('\n\n');
  const compare =
    previousTag && repo
      ? `\n\n**Full changelog**: https://github.com/${repo}/compare/${encodeURIComponent(previousTag)}...${encodeURIComponent(tag)}`
      : '';
  const intro = previousTag ? '' : `First release of **${parsed.plugin}**.\n\n`;
  return `${intro}${body || 'Maintenance release with no user-facing changes.'}${compare}\n`;
}

function git(...args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function publishedTags(): Set<string> | undefined {
  const source = process.env.RELEASED_TAGS_FROM;
  if (source === 'none') return new Set();
  if (source !== 'github') return undefined;
  const out = execFileSync('gh', ['release', 'list', '--limit', '1000', '--exclude-drafts', '--json', 'tagName', '--jq', '.[].tagName'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return new Set(out.split('\n').filter(Boolean));
}

export function previousRelease(tag: string, tags: string[], published?: Set<string>): string | undefined {
  const { plugin, version } = parseTag(tag)!;
  return tags
    .filter((t) => t !== tag && parseTag(t)?.plugin === plugin)
    .filter((t) => published === undefined || published.has(t))
    .filter((t) => compareVersions(parseTag(t)!.version, version) < 0)
    .sort((a, b) => compareVersions(parseTag(a)!.version, parseTag(b)!.version))
    .at(-1);
}

function previousTagOf(tag: string): string | undefined {
  const { plugin } = parseTag(tag)!;
  return previousRelease(tag, git('tag', '--list', `${plugin}@v*`).split('\n').filter(Boolean), publishedTags());
}

function pathsIn(tag: string): string[] {
  return PLUGIN_PATHS.filter((p) => git('ls-tree', '--name-only', tag, '--', p) !== '');
}

function commitsBetween(previousTag: string | undefined, tag: string): Commit[] {
  const range = previousTag ? `${previousTag}..${tag}` : tag;
  const out = git('log', '--no-merges', '--format=%H%x09%s', range, '--', ...PLUGIN_PATHS);
  return out
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [sha, subject] = line.split('\t');
      return { sha, subject: subject.replace(/ \(#\d+\)$/, '') };
    });
}

function main(): void {
  const [command, tag, out] = process.argv.slice(2);
  const parsed = tag ? parseTag(tag) : undefined;
  if (!parsed || !['verify', 'notes', 'package'].includes(command) || (command === 'package' && !out)) {
    console.error('usage: release.ts verify <plugin@vX.Y.Z> | notes <plugin@vX.Y.Z> [out] | package <plugin@vX.Y.Z> <out.zip>');
    process.exit(64);
  }
  if (command === 'package') {
    mkdirSync(dirname(out), { recursive: true });
    git('archive', '--format=zip', '-o', out, tag, '--', ...pathsIn(tag));
    console.log(`✔ wrote ${out}`);
    return;
  }
  const previousTag = previousTagOf(tag);
  const commits = commitsBetween(previousTag, tag);

  if (command === 'verify') {
    const manifest = existsSync(PLUGIN_MANIFEST) ? JSON.parse(readFileSync(PLUGIN_MANIFEST, 'utf8')) : {};
    let onMain = true;
    try {
      git('merge-base', '--is-ancestor', tag, 'origin/main');
    } catch {
      onMain = false;
    }
    const issues = verifyRelease({
      tag,
      manifestName: manifest.name,
      manifestVersion: manifest.version,
      previousVersion: previousTag ? parseTag(previousTag)!.version : undefined,
      commits,
      onMain,
    });
    if (issues.length) {
      console.error([`✖ release ${tag} cannot be published:`, ...issues.map((i) => `  - ${i}`)].join('\n'));
      process.exit(1);
    }
    console.log(`✔ ${tag} is ready (previous: ${previousTag ?? 'none'}, ${commits.length} change(s))`);
    return;
  }

  const notes = releaseNotes(tag, previousTag, commits, process.env.REPO);
  const issues = findNonLatin(notes, 'release notes');
  if (issues.length) {
    console.error(issues.join('\n'));
    process.exit(1);
  }
  if (out) {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, notes);
  }
  else process.stdout.write(notes);
}

if (process.argv[1]?.endsWith('release.ts')) main();
