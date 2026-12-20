export const COMMIT_TYPES = [
  'feat',
  'fix',
  'sync',
  'patch',
  'remove',
  'docs',
  'refactor',
  'test',
  'ci',
  'build',
  'chore',
  'revert',
] as const;

export const SKILL_SCOPE_TYPES = new Set(['sync', 'patch', 'remove']);

export const ALLOWED_LICENSES = [
  'MIT',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'ISC',
  '0BSD',
  'CC-BY-4.0',
];

export const MAX_HEADER_LENGTH = 72;
export const MAX_PR_TITLE_LENGTH = 65;
export const MAX_BODY_LINE_LENGTH = 100;
export const MAX_BODY_LENGTH = 150;
export const MAX_BRANCH_LENGTH = 50;
export const MAX_SUMMARY_LENGTH = 400;

const HEADER_RE = /^(?<type>[a-z]+)(?:\((?<scope>[^)]*)\))?(?<breaking>!)?: (?<subject>.*)$/;
const BUNDLE_SCOPE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)?$/;
const SKILL_SCOPE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*$/;
const NON_LATIN_RE = /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u;
const AUTOSQUASH_RE = /^(fixup|squash|amend)! /;
const TRAILER_RE = /^[A-Za-z][A-Za-z0-9-]*: \S/;
const KNOWN_TRAILER_RE =
  /^(co-authored-by|signed-off-by|reviewed-by|acked-by|tested-by|reported-by|suggested-by|helped-by|change-id|generated-by|assisted-by|cc|see-also)\s*:/i;
const PR_NUMBER_SUFFIX_RE = / \(#\d+\)$/;
const SHA_PIN_RE = /^https:\/\/\S+\s*@\s*[0-9a-f]{7,64}$/;
const SCISSORS = '# ------------------------ >8 ------------------------';
const BRANCH_RE = new RegExp(`^(${COMMIT_TYPES.join('|')})/[a-z0-9]+(?:-[a-z0-9]+)*$`);
export const RELEASE_TAG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*@v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

export type Issue = string;

export function normalizeNewlines(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

export function findNonLatin(text: string, label: string): Issue[] {
  const issues: Issue[] = [];
  normalizeNewlines(text)
    .split('\n')
    .forEach((line, i) => {
      if (NON_LATIN_RE.test(line)) {
        issues.push(`${label} line ${i + 1} uses non-Latin script; write it in English: "${line.trim().slice(0, 60)}"`);
      }
    });
  return issues;
}

export function findTrailers(text: string, label: string): Issue[] {
  const message = normalizeNewlines(text).trim();
  const lines = message.split('\n');
  const issues: Issue[] = [];
  lines.forEach((line, i) => {
    if (i > 0 && KNOWN_TRAILER_RE.test(line)) {
      issues.push(`${label} line ${i + 1} is a "${line.split(':')[0]}:" trailer; trailers are not used in this repository`);
    }
  });
  const paragraphs = message.split(/\n[ \t]*\n/);
  const last = paragraphs.at(-1)!.split('\n');
  if (paragraphs.length > 1 && issues.length === 0 && last.every((l) => TRAILER_RE.test(l))) {
    issues.push(
      `${label} ends with a "Key: value" paragraph, which git reads as trailers; ` +
        'remove it or reword it as a sentence',
    );
  }
  return issues;
}

export function lintBranchName(name: string): Issue[] {
  if (name === 'main') return [];
  const issues: Issue[] = [];
  if (!BRANCH_RE.test(name)) {
    issues.push(
      `branch "${name}" must look like "<type>/<short-description>" in lowercase kebab-case, ` +
        `e.g. "feat/add-unslop"; types: ${COMMIT_TYPES.join(', ')}`,
    );
  }
  if (name.length > MAX_BRANCH_LENGTH) {
    issues.push(`branch "${name}" is ${name.length} characters; the limit is ${MAX_BRANCH_LENGTH}`);
  }
  return issues;
}

export function lintTagName(name: string): Issue[] {
  return RELEASE_TAG_RE.test(name) ? [] : [`tag "${name}" must look like "<bundle>@v1.2.3"`];
}

export function headerType(header: string): string | undefined {
  return HEADER_RE.exec(header.trim())?.groups?.type;
}

export function lintHeader(header: string, opts: { label?: string; max?: number } = {}): Issue[] {
  const label = opts.label ?? 'header';
  const max = opts.max ?? MAX_HEADER_LENGTH;
  const issues: Issue[] = [...findNonLatin(header, label)];
  if (header.length > max) issues.push(`${label} is ${header.length} characters; the limit is ${max}`);
  const m = HEADER_RE.exec(header);
  if (!m?.groups) {
    issues.push(`${label} must look like "type(scope): subject", e.g. "sync(docs/unslop): upstream a1b2c3d -> e4f5g6h"`);
    return issues;
  }
  const { type, scope, subject } = m.groups;
  if (!(COMMIT_TYPES as readonly string[]).includes(type)) {
    issues.push(`unknown type "${type}"; use one of: ${COMMIT_TYPES.join(', ')}`);
  }
  if (SKILL_SCOPE_TYPES.has(type)) {
    if (scope === undefined || !SKILL_SCOPE_RE.test(scope)) {
      issues.push(`type "${type}" needs a "bundle/skill" scope, e.g. "${type}(docs/unslop): ..."`);
    }
  } else if (scope !== undefined && !BUNDLE_SCOPE_RE.test(scope)) {
    issues.push(`scope "${scope}" must be kebab-case "bundle" or "bundle/skill"`);
  }
  if (!subject.trim()) {
    issues.push(`${label} has no subject after "${type}: "`);
  } else {
    if (/^[A-Z][a-z]*(?![A-Za-z0-9])/.test(subject)) issues.push(`subject must start in lowercase: "${subject}"`);
    if (subject.endsWith('.')) issues.push('subject must not end with a period');
  }
  return issues;
}

export function cleanCommitMessage(raw: string): string {
  const text = normalizeNewlines(raw);
  const cut = text.indexOf(SCISSORS);
  return (cut >= 0 ? text.slice(0, cut) : text)
    .split('\n')
    .filter((line) => !line.startsWith('#'))
    .join('\n')
    .trim();
}

export interface CommitLintOptions {
  ci?: boolean;
  stripComments?: boolean;
  merging?: boolean;
  onMain?: boolean;
}

export function lintCommitMessage(raw: string, opts: CommitLintOptions = {}): Issue[] {
  const message = opts.stripComments ? cleanCommitMessage(raw) : normalizeNewlines(raw).trim();
  if (!message) return ['commit message is empty'];
  const lines = message.split('\n');
  const header = opts.onMain ? lines[0].replace(PR_NUMBER_SUFFIX_RE, '') : lines[0];
  const rest = lines.slice(1);

  if (opts.merging) return [...findNonLatin(message, 'message'), ...findTrailers(message, 'message')];
  if (AUTOSQUASH_RE.test(header)) {
    if (opts.ci) return ['fixup!/squash!/amend! commits must be squashed before merging'];
    return findNonLatin(message, 'message');
  }

  const issues = lintHeader(header);
  if (rest.length > 0 && rest[0].trim() !== '') issues.push('leave a blank line between the header and the body');
  rest.forEach((line, i) => {
    const n = i + 2;
    if (NON_LATIN_RE.test(line)) {
      issues.push(`body line ${n} uses non-Latin script; write it in English: "${line.trim().slice(0, 60)}"`);
    }
    if (line.length > MAX_BODY_LINE_LENGTH && !/https?:\/\//.test(line)) {
      issues.push(`body line ${n} is ${line.length} characters; wrap at ${MAX_BODY_LINE_LENGTH}`);
    }
  });
  issues.push(...lintBodyLength(rest.join('\n'), 'body'));
  issues.push(...findTrailers(message, 'message'));
  return issues;
}

export function lintBodyLength(body: string, label: string): Issue[] {
  const text = normalizeNewlines(body).trim().replace(/\s*\n\s*/g, ' ');
  if (text.length <= MAX_BODY_LENGTH) return [];
  return [
    `${label} is ${text.length} characters; keep it within ${MAX_BODY_LENGTH} and say only why. ` +
      'Split large changes into smaller commits',
  ];
}

export const PR_SECTIONS = ['Summary', 'Type of change', 'Source & license', 'Checklist'] as const;
const VENDORING_CHANGES = ['New skill', 'Upstream sync'];
const CHECKBOX_RE = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s*(.*?)\s*$/;

export interface PrTemplate {
  types: string[];
  checklist: string[];
}

function stripHtmlComments(text: string): string {
  return text.replace(/<!--[\s\S]*?-->/g, '');
}

function stripCodeFences(text: string): string {
  return text.replace(/^(\s*)(```|~~~)[\s\S]*?^\s*\2[^\n]*$/gm, '');
}

function maskFencedHeadings(text: string): string {
  let fence: string | undefined;
  return text
    .split('\n')
    .map((line) => {
      const m = /^\s*(```|~~~)/.exec(line);
      if (m) fence = fence === undefined ? m[1] : fence === m[1] ? undefined : fence;
      else if (fence !== undefined && line.startsWith('#')) return ` ${line}`;
      return line;
    })
    .join('\n');
}

function splitSections(body: string): { sections: Map<string, string>; duplicates: string[] } {
  const sections = new Map<string, string>();
  const duplicates: string[] = [];
  let current: string | undefined;
  for (const line of body.split('\n')) {
    const h = /^##\s+(.+?)\s*#*\s*$/.exec(line);
    if (h) {
      current = h[1];
      if (sections.has(current)) duplicates.push(current);
      else sections.set(current, '');
    } else if (current !== undefined && !duplicates.includes(current)) {
      sections.set(current, `${sections.get(current)}${line}\n`);
    }
  }
  return { sections, duplicates };
}

function checkboxes(section: string): { checked: boolean; text: string }[] {
  return section
    .split('\n')
    .map((l) => CHECKBOX_RE.exec(l))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ checked: m[1] !== ' ', text: m[2] }));
}

export function parsePrTemplate(template: string): PrTemplate {
  const { sections } = splitSections(stripCodeFences(stripHtmlComments(normalizeNewlines(template))));
  return {
    types: checkboxes(sections.get('Type of change') ?? '').map((c) => c.text),
    checklist: checkboxes(sections.get('Checklist') ?? '').map((c) => c.text),
  };
}

export function lintPrTitle(title: string): Issue[] {
  return lintHeader(title.trim(), { label: 'PR title', max: MAX_PR_TITLE_LENGTH });
}

export interface PrBodyOptions {
  title?: string;
  changedSkills?: string[];
}

export function lintPrBody(rawBody: string, template: PrTemplate, opts: PrBodyOptions = {}): Issue[] {
  const normalized = normalizeNewlines(rawBody);
  const issues: Issue[] = findNonLatin(stripHtmlComments(normalized), 'PR body');
  const body = stripCodeFences(stripHtmlComments(normalized));
  const { sections, duplicates } = splitSections(body);

  for (const d of duplicates) issues.push(`section "## ${d}" appears more than once`);
  for (const name of sections.keys()) {
    if (!(PR_SECTIONS as readonly string[]).includes(name)) {
      issues.push(`section "## ${name}" is not in the template; use only ${PR_SECTIONS.map((s) => `"## ${s}"`).join(', ')}`);
    }
  }
  const missing = PR_SECTIONS.filter((s) => !sections.has(s));
  if (missing.length) {
    issues.push(
      `PR body is missing section(s): ${missing.map((s) => `"## ${s}"`).join(', ')}; ` +
        'start from .github/pull_request_template.md',
    );
    return issues;
  }

  const summary = (splitSections(maskFencedHeadings(stripHtmlComments(normalized))).sections.get('Summary') ?? '').trim();
  if (!summary) issues.push('"## Summary" is empty');
  else if (summary.length > MAX_SUMMARY_LENGTH) {
    issues.push(`"## Summary" is ${summary.length} characters; keep it within ${MAX_SUMMARY_LENGTH}`);
  }

  const typeBoxes = checkboxes(sections.get('Type of change')!);
  const checkedTypes = typeBoxes.filter((b) => b.checked).map((b) => b.text);
  for (const t of checkedTypes) {
    if (!template.types.includes(t)) issues.push(`"${t}" is not a change type from the template`);
  }
  if (checkedTypes.filter((t) => template.types.includes(t)).length === 0) {
    issues.push('check at least one box under "## Type of change"');
  }

  const titleType = opts.title ? headerType(opts.title) : undefined;
  const changedSkills = opts.changedSkills ?? [];
  const vendoring = checkedTypes.some((t) => VENDORING_CHANGES.includes(t)) || changedSkills.length > 0;
  if (titleType === 'sync' && !checkedTypes.includes('Upstream sync')) {
    issues.push('a "sync" PR must check "Upstream sync"');
  }
  if (vendoring) issues.push(...lintSourceTable(sections.get('Source & license')!, changedSkills));

  const boxes = checkboxes(sections.get('Checklist')!);
  for (const item of template.checklist) {
    const box = boxes.find((b) => b.text.startsWith(item));
    if (!box) issues.push(`checklist item is missing: "${item.slice(0, 80)}"`);
    else if (!box.checked) issues.push(`checklist item not checked: "${item.slice(0, 80)}"`);
  }

  return issues;
}

function lintSourceTable(section: string, changedSkills: string[]): Issue[] {
  const issues: Issue[] = [];
  const rows = section
    .split('\n')
    .filter((l) => l.trim().startsWith('|'))
    .map((l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()))
    .filter((cells) => cells.length >= 3 && !cells.every((c) => /^:?-+:?$/.test(c)) && cells[0] !== 'Skill');
  const filled = rows.filter((cells) => cells.some((c) => c !== ''));
  if (filled.length === 0) {
    return ['"## Source & license" needs one table row per new or synced skill'];
  }
  for (const skill of changedSkills) {
    if (!filled.some(([name]) => name === skill)) {
      issues.push(`"## Source & license" needs a row for "${skill}", whose UPSTREAM.json changes in this PR`);
    }
  }
  for (const [skill, upstream, license] of filled) {
    const name = skill || '(unnamed row)';
    if (!skill) issues.push('a "## Source & license" row has no skill name');
    if (!SHA_PIN_RE.test(upstream)) issues.push(`${name}: upstream must be "https://... @ <commit sha>"`);
    if (!ALLOWED_LICENSES.includes(license)) {
      issues.push(`${name}: license "${license}" is not allowed; use an SPDX id from: ${ALLOWED_LICENSES.join(', ')}`);
    }
  }
  return issues;
}

export function formatIssues(what: string, issues: Issue[]): string {
  return [
    `✖ ${what} does not follow the supernova format (see CONTRIBUTING.md):`,
    ...issues.map((i) => `  - ${i}`),
  ].join('\n');
}
