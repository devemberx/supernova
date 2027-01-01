import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { findNonLatin, normalizeNewlines, type Issue } from './rules.ts';

export const PLUGIN_MANIFEST = '.claude-plugin/plugin.json';
export const MARKETPLACE_NAME = 'supernova';

export interface PluginManifest {
  name: string;
  version: string;
  description: string;
  author: { name: string; url?: string };
  homepage: string;
  repository: string;
  hooks?: string;
}

const HOOKS_RE = /^\.\/(?:[\w-]+\/)*[\w-]+\.json$/;
const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const HTTPS_RE = /^https:\/\/\S+$/;

export function lintManifest(data: unknown): Issue[] {
  const label = PLUGIN_MANIFEST;
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return [`${label} must be a JSON object`];
  const m = data as Record<string, unknown>;
  const issues: Issue[] = [];
  if (typeof m.name !== 'string' || !NAME_RE.test(m.name)) issues.push(`${label}: "name" must be kebab-case`);
  if (typeof m.version !== 'string' || !SEMVER_RE.test(m.version)) {
    issues.push(`${label}: "version" must be a semantic version such as 1.2.3`);
  }
  if (typeof m.description !== 'string' || !m.description.trim()) {
    issues.push(`${label}: "description" must be a non-empty string`);
  } else {
    issues.push(...findNonLatin(m.description, `${label}: "description"`));
  }
  const author = m.author as Record<string, unknown> | undefined;
  if (typeof author?.name !== 'string' || !author.name.trim()) issues.push(`${label}: "author.name" is required`);
  for (const key of ['homepage', 'repository']) {
    if (typeof m[key] !== 'string' || !HTTPS_RE.test(m[key] as string)) issues.push(`${label}: "${key}" must be an https URL`);
  }
  if (m.hooks !== undefined && (typeof m.hooks !== 'string' || !HOOKS_RE.test(m.hooks))) {
    issues.push(`${label}: "hooks" must be a path such as ./bootstrap/hooks.json`);
  }
  return issues;
}

function json(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

export function renderManifests(m: PluginManifest): Record<string, string> {
  const { name, version, description, author, homepage, repository, hooks } = m;
  return {
    '.claude-plugin/marketplace.json': json({
      name: MARKETPLACE_NAME,
      owner: author,
      metadata: { description },
      plugins: [{ name, source: './', description }],
    }),
    '.agents/plugins/marketplace.json': json({
      name: MARKETPLACE_NAME,
      interface: { displayName: MARKETPLACE_NAME },
      plugins: [
        {
          name,
          source: { source: 'local', path: './' },
          policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' },
          category: 'Developer Tools',
        },
      ],
    }),
    '.codex-plugin/plugin.json': json({ name, version, description, author, homepage, repository, skills: './skills/', hooks }),
    '.antigravity-plugin/plugin.json': json({ name, version, description, author, homepage, repository }),
    '.cursor-plugin/plugin.json': json({ name, version, description, author: { name: author.name }, homepage, repository }),
  };
}

export function readManifest(root: string): { manifest?: PluginManifest; issues: Issue[] } {
  const file = join(root, PLUGIN_MANIFEST);
  if (!existsSync(file)) return { issues: [`${PLUGIN_MANIFEST} is missing`] };
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return { issues: [`${PLUGIN_MANIFEST} is not valid JSON`] };
  }
  const issues = lintManifest(data);
  return issues.length ? { issues } : { manifest: data as PluginManifest, issues };
}

export function staleManifests(root: string, manifest: PluginManifest): string[] {
  return Object.entries(renderManifests(manifest))
    .filter(([path, content]) => {
      const file = join(root, path);
      return !existsSync(file) || normalizeNewlines(readFileSync(file, 'utf8')) !== content;
    })
    .map(([path]) => path);
}

export function writeManifests(root: string, manifest: PluginManifest): string[] {
  return Object.entries(renderManifests(manifest)).map(([path, content]) => {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
    return path;
  });
}

function run(): void {
  const { values } = parseArgs({
    options: { root: { type: 'string', default: '.' }, check: { type: 'boolean', default: false } },
  });
  const { manifest, issues } = readManifest(values.root);
  if (!manifest) {
    console.error(['✖ cannot build the agent manifests until these are fixed:', ...issues.map((i) => `  - ${i}`)].join('\n'));
    process.exit(1);
  }
  if (!values.check) {
    writeManifests(values.root, manifest);
    console.log(`✔ wrote the agent manifests from ${PLUGIN_MANIFEST}`);
    return;
  }
  const stale = staleManifests(values.root, manifest);
  if (stale.length) {
    console.error(
      [`✖ these files do not match ${PLUGIN_MANIFEST}. Run \`npm run manifests\` and commit the result:`, ...stale.map((p) => `  - ${p}`)].join('\n'),
    );
    process.exit(1);
  }
  console.log(`✔ every agent manifest matches ${PLUGIN_MANIFEST}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run();
