import { posix, relative, resolve } from 'node:path';
import {
  findNonLatin,
  findTrailers,
  formatIssues,
  lintBodyLength,
  lintBranchName,
  lintHeader,
  lintTagName,
  lintPrBody,
  lintPrTitle,
  MAX_BODY_LINE_LENGTH,
  RELEASE_TAG_RE,
  type Issue,
  type PrTemplate,
} from './rules.ts';

export interface GuardContext {
  cwd: string;
  root: string;
  template: PrTemplate;
  readFile(path: string): string | undefined;
  currentBranch(): string | undefined;
  prFiles(pr?: string): string[] | undefined;
}

interface Token {
  value: string;
  op: boolean;
  dollar: boolean;
}

const HEREDOC_RE = /<<(-?)[ \t]*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\2/;
const HEREDOC_REF_RE = /^<<__HD(\d+)__$/;
const CAT_HEREDOC_RE = /^\$\(\s*cat\s*<<__HD(\d+)__\s*\)$/;
const PROTECTED_PATHS = [
  '.githooks',
  'scripts/lint',
  'scripts/hooks',
  '.claude/settings.json',
  '.codex/hooks.json',
  '.github/workflows',
];
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh']);
const KEYWORDS = new Set(['if', 'then', 'elif', 'else', 'while', 'until', 'do', '!', '{', '}', 'fi', 'done', 'time']);
const WRAPPERS = new Set(['sudo', 'command', 'builtin', 'nohup', 'exec', 'nice', 'timeout', 'xargs', 'stdbuf', 'env']);
const WRAPPER_OPTS_WITH_ARG: Record<string, string[]> = {
  env: ['-u', '--unset', '-C', '--chdir', '-S', '--split-string'],
  nice: ['-n', '--adjustment'],
  timeout: ['-s', '--signal', '-k', '--kill-after'],
  xargs: ['-I', '-n', '-P', '-L', '-d', '-E', '-s', '-a', '--max-args', '--max-procs', '--delimiter', '--arg-file'],
  sudo: ['-u', '-g', '-C', '-D', '-h', '-p', '-U'],
};
const GIT_CONFIG_ENV_RE = /^(?:export\s+)?GIT_CONFIG(?:_[A-Z0-9_]+)?=/;
const SENSITIVE_CONFIG_RE = /^(?:core\.hookspath|alias\..+|include\.path|includeif\..+\.path)$/i;
const MAX_DEPTH = 5;

export function extractHeredocs(command: string): { text: string; bodies: string[] } {
  const bodies: string[] = [];
  let text = command;
  let from = 0;
  for (;;) {
    const m = HEREDOC_RE.exec(text.slice(from));
    if (!m) break;
    const start = from + m.index;
    const end = start + m[0].length;
    const nl = text.indexOf('\n', end);
    if (nl < 0) break;
    const lines = text.slice(nl + 1).split('\n');
    const close = lines.findIndex((l) => (m[1] ? l.replace(/^\t+/, '') : l).trim() === m[3]);
    if (close < 0) break;
    bodies.push(lines.slice(0, close).join('\n'));
    const ref = `<<__HD${bodies.length - 1}__`;
    const rest = lines.slice(close + 1).join('\n');
    text = `${text.slice(0, start)}${ref}${text.slice(end, nl + 1)}${rest}`;
    from = start + ref.length;
  }
  return { text, bodies };
}

export function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let value = '';
  let dollar = false;
  let inWord = false;
  const push = () => {
    if (inWord) tokens.push({ value, op: false, dollar });
    value = '';
    dollar = false;
    inWord = false;
  };
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === ' ' || c === '\t') {
      push();
      i++;
    } else if (c === '\n' || c === ';' || c === '(' || c === ')') {
      push();
      tokens.push({ value: c, op: true, dollar: false });
      i++;
    } else if (c === '&' || c === '|') {
      push();
      const two = text.slice(i, i + 2);
      const op = two === '&&' || two === '||' ? two : c;
      tokens.push({ value: op, op: true, dollar: false });
      i += op.length;
    } else if (c === '#' && !inWord) {
      while (i < text.length && text[i] !== '\n') i++;
    } else if (c === "'") {
      const close = text.indexOf("'", i + 1);
      const end = close < 0 ? text.length : close;
      value += text.slice(i + 1, end);
      inWord = true;
      i = end + 1;
    } else if (c === '"') {
      inWord = true;
      i++;
      while (i < text.length && text[i] !== '"') {
        if (text[i] === '\\' && i + 1 < text.length && '"\\$`\n'.includes(text[i + 1])) {
          if (text[i + 1] !== '\n') value += text[i + 1];
          i += 2;
        } else {
          if (text[i] === '$' || text[i] === '`') dollar = true;
          value += text[i];
          i++;
        }
      }
      i++;
    } else if (c === '\\') {
      if (text[i + 1] !== '\n') value += text[i + 1] ?? '';
      inWord = true;
      i += 2;
    } else if (c === '`') {
      const close = text.indexOf('`', i + 1);
      const end = close < 0 ? text.length : close;
      value += text.slice(i, end + 1);
      dollar = true;
      inWord = true;
      i = end + 1;
    } else if (c === '$' && text[i + 1] === '(') {
      let depth = 0;
      const start = i;
      for (; i < text.length; i++) {
        if (text[i] === '(') depth++;
        else if (text[i] === ')' && --depth === 0) break;
      }
      value += text.slice(start, i + 1);
      dollar = true;
      inWord = true;
      i++;
    } else {
      if (c === '$' || c === '`') dollar = true;
      value += c;
      inWord = true;
      i++;
    }
  }
  push();
  return tokens;
}

function stripPrefixes(cmd: Token[]): Token[] {
  let i = 0;
  for (;;) {
    while (i < cmd.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(cmd[i].value) || KEYWORDS.has(cmd[i].value))) i++;
    const wrapper = cmd[i]?.value;
    if (wrapper === undefined || !WRAPPERS.has(wrapper)) break;
    i++;
    const withArg = WRAPPER_OPTS_WITH_ARG[wrapper] ?? [];
    while (i < cmd.length && (cmd[i].value.startsWith('-') || (wrapper === 'env' && /^[A-Za-z_][A-Za-z0-9_]*=/.test(cmd[i].value)))) {
      if (withArg.includes(cmd[i].value)) i++;
      i++;
    }
    if (wrapper === 'timeout' && i < cmd.length) i++;
  }
  return cmd.slice(i);
}

function rawCommands(tokens: Token[]): Token[][] {
  const out: Token[][] = [[]];
  for (const t of tokens) {
    if (t.op) out.push([]);
    else out[out.length - 1].push(t);
  }
  return out.filter((cmd) => cmd.length > 0);
}

function substitutions(value: string): string[] {
  const found: string[] = [];
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '$' && value[i + 1] === '(') {
      let depth = 0;
      let j = i + 1;
      for (; j < value.length; j++) {
        if (value[j] === '(') depth++;
        else if (value[j] === ')' && --depth === 0) break;
      }
      found.push(value.slice(i + 2, j));
      i = j;
    } else if (value[i] === '`') {
      const end = value.indexOf('`', i + 1);
      if (end < 0) break;
      found.push(value.slice(i + 1, end));
      i = end;
    }
  }
  return found;
}

function isAbbrevOf(token: string, full: string, min: string): boolean {
  const name = token.split('=')[0];
  return name.startsWith(min) && full.startsWith(name);
}

const isNoVerify = (t: string) => isAbbrevOf(t, '--no-verify', '--no-veri');

interface Flags {
  values: Map<string, Token>;
  bools: Set<string>;
  positionals: Token[];
}

function parseFlags(args: Token[], withValue: Record<string, string>, bools: Record<string, string>): Flags {
  const flags: Flags = { values: new Map(), bools: new Set(), positionals: [] };
  for (let i = 0; i < args.length; i++) {
    const t = args[i];
    const [name, attached] = t.value.startsWith('--') ? t.value.split(/=(.*)/s, 2) : [t.value, undefined];
    if (name in withValue) {
      if (attached !== undefined) flags.values.set(withValue[name], { ...t, value: attached });
      else if (args[i + 1]) flags.values.set(withValue[name], args[++i]);
    } else if (name in bools) {
      flags.bools.add(bools[name]);
    } else if (!t.value.startsWith('-') || t.value === '-') {
      flags.positionals.push(t);
    }
  }
  return flags;
}

function resolveText(token: Token, bodies: string[]): string | undefined {
  if (!token.dollar) return token.value;
  const m = CAT_HEREDOC_RE.exec(token.value.trim());
  return m ? bodies[Number(m[1])] : undefined;
}

function stdinHeredoc(cmd: Token[], bodies: string[]): string | undefined {
  for (const t of cmd) {
    const m = HEREDOC_REF_RE.exec(t.value);
    if (m) return bodies[Number(m[1])];
  }
  return undefined;
}

function readTextArg(
  flags: Flags,
  inline: string,
  file: string,
  cmd: Token[],
  bodies: string[],
  ctx: GuardContext,
): { text?: string; error?: string; given: boolean } {
  const inl = flags.values.get(inline);
  if (inl) {
    const text = resolveText(inl, bodies);
    return text === undefined
      ? { given: true, error: 'cannot read the text: use a literal string, a quoted heredoc or a file' }
      : { given: true, text };
  }
  const f = flags.values.get(file);
  if (f) {
    if (f.value === '-') {
      const text = stdinHeredoc(cmd, bodies);
      return text === undefined ? { given: true, error: 'pass stdin as a heredoc so it can be checked' } : { given: true, text };
    }
    const text = f.dollar ? undefined : ctx.readFile(resolve(ctx.cwd, f.value));
    return text === undefined
      ? { given: true, error: `cannot read "${f.value}"; write the file in an earlier, separate command` }
      : { given: true, text };
  }
  return { given: false };
}

function repoPath(ctx: GuardContext, p: string): string {
  return relative(ctx.root, resolve(ctx.cwd, p)).split('\\').join(posix.sep);
}

export function protectedTarget(root: string, cwd: string, path: string): string | undefined {
  const rel = posix.normalize(relative(root, resolve(cwd, path)).split('\\').join(posix.sep));
  if (rel.startsWith('..') || posix.isAbsolute(rel)) return undefined;
  if (rel === '.' || rel === '') return '.';
  if (rel === '.git' || rel.startsWith('.git/')) return rel;
  const hit = PROTECTED_PATHS.some((prot) => rel === prot || rel.startsWith(`${prot}/`) || prot.startsWith(`${rel}/`));
  return hit ? rel : undefined;
}

function touchesProtected(ctx: GuardContext, paths: Token[]): string | undefined {
  for (const p of paths) {
    const hit = protectedTarget(ctx.root, ctx.cwd, p.value);
    if (hit) return hit;
  }
  return undefined;
}

const block = (msg: string) => `Blocked by the supernova guard: ${msg}`;

function checkConfigAssignment(value: string): string | null {
  const m = /^([^=]+)=(.*)$/.exec(value);
  if (!m) return null;
  const [, key, val] = m;
  if (/^core\.hookspath$/i.test(key) && posix.normalize(val) !== '.githooks') {
    return block('core.hooksPath must stay ".githooks" in this repository.');
  }
  if (SENSITIVE_CONFIG_RE.test(key) && !/^core\.hookspath$/i.test(key)) {
    return block(`setting "${key}" can redefine git commands or load other config; ask the user to do it.`);
  }
  return null;
}

function createdBranch(sub: string | undefined, args: Token[]): string | undefined {
  const values = args.map((t) => t.value);
  const after = (...flags: string[]) => {
    for (let i = 0; i < values.length; i++) {
      for (const f of flags) {
        if (values[i] === f) return values[i + 1];
        if (f.startsWith('--') && values[i].startsWith(`${f}=`)) return values[i].slice(f.length + 1);
      }
    }
    return undefined;
  };
  if (sub === 'checkout') return after('-b', '-B', '--orphan');
  if (sub === 'switch') return after('-c', '-C', '--create', '--force-create', '--orphan');
  if (sub === 'worktree' && values[0] === 'add') return after('-b', '-B');
  if (sub === 'branch') {
    const flags = values.filter((v) => v.startsWith('-'));
    const positionals = values.filter((v) => !v.startsWith('-'));
    const readOnly = ['-d', '-D', '--delete', '-l', '--list', '-a', '--all', '-r', '--remotes', '--show-current',
      '--contains', '--no-contains', '--merged', '--no-merged', '--points-at', '-v', '-vv', '--verbose',
      '-u', '--set-upstream-to', '--unset-upstream', '--edit-description', '--format', '--sort', '--column'];
    if (flags.some((f) => readOnly.includes(f.split('=')[0]))) return undefined;
    if (flags.some((f) => ['-m', '-M', '--move', '-c', '-C', '--copy'].includes(f))) return positionals.at(-1);
    return positionals[0];
  }
  return undefined;
}

function checkGit(cmd: Token[], outerCtx: GuardContext): string | null {
  let ctx = outerCtx;
  let i = 1;
  while (i < cmd.length && cmd[i].value.startsWith('-')) {
    const v = cmd[i].value;
    if (v === '-c') {
      const r = checkConfigAssignment(cmd[i + 1]?.value ?? '');
      if (r) return r;
      i += 2;
    } else if (/^--config-env=/i.test(v)) {
      const key = v.slice('--config-env='.length).split('=')[0];
      if (SENSITIVE_CONFIG_RE.test(key)) return block(`--config-env for "${key}" is not allowed here.`);
      i++;
    } else if (v === '-C') {
      const target = resolve(ctx.cwd, cmd[i + 1]?.value ?? '.');
      if (relative(ctx.root, target).startsWith('..')) return null;
      ctx = { ...ctx, cwd: target };
      i += 2;
    } else if (['--git-dir', '--work-tree', '--namespace'].includes(v)) {
      i += 2;
    } else {
      i++;
    }
  }
  const sub = cmd[i]?.value;
  const args = cmd.slice(i + 1);

  if (['commit', 'push', 'merge', 'rebase', 'cherry-pick', 'revert', 'am', 'pull'].includes(sub ?? '')) {
    if (args.some((t) => isNoVerify(t.value))) {
      return block('--no-verify skips the commit checks. Fix the message instead.');
    }
  }

  if (sub === 'commit') {
    const shortWithArg = new Set(['m', 'F', 'c', 'C', 't']);
    const longWithArg = new Set([
      '--message', '--file', '--author', '--date', '--template', '--reuse-message', '--reedit-message',
      '--fixup', '--squash', '--cleanup', '--trailer', '--pathspec-from-file',
    ]);
    for (let j = 0; j < args.length; j++) {
      const v = args[j].value;
      if (v === '--') break;
      if (v.startsWith('--')) {
        if (longWithArg.has(v)) j++;
      } else if (/^-[A-Za-z]/.test(v)) {
        for (let k = 1; k < v.length; k++) {
          const ch = v[k];
          if (ch === 'n') return block('`git commit -n` skips the commit checks. Fix the message instead.');
          if (ch === 'u' || ch === 'S') break;
          if (shortWithArg.has(ch)) {
            if (k === v.length - 1) j++;
            break;
          }
        }
      }
    }
  }

  const created = createdBranch(sub, args);
  if (created !== undefined) {
    const issues = lintBranchName(created);
    if (issues.length) return formatIssues('branch name', issues);
  }

  if (sub === 'push') {
    const flags = parseFlags(
      args,
      { '--repo': 'repo', '-o': 'o', '--push-option': 'o', '--receive-pack': 'rp', '--exec': 'rp' },
      { '--all': 'all', '--mirror': 'mirror', '-d': 'delete', '--delete': 'delete', '--tags': 'tags' },
    );
    if (flags.bools.has('all') || flags.bools.has('mirror')) {
      return block('--all/--mirror would push main; push a feature branch instead.');
    }
    const [, ...refspecs] = flags.positionals.map((t) => t.value);
    const branch = ctx.currentBranch();
    const targets: string[] = [];
    const tags: string[] = [];
    if (refspecs.length === 0 && branch !== undefined && !flags.bools.has('tags')) targets.push(branch);
    for (let k = 0; k < refspecs.length; k++) {
      const bare = refspecs[k].replace(/^\+/, '');
      if (bare === 'tag') {
        if (refspecs[k + 1]) tags.push(refspecs[++k]);
        continue;
      }
      const colon = bare.lastIndexOf(':');
      const dstRaw = colon >= 0 ? bare.slice(colon + 1) : bare;
      if (dstRaw.startsWith('refs/tags/')) {
        tags.push(dstRaw.slice('refs/tags/'.length));
        continue;
      }
      if (colon < 0 && RELEASE_TAG_RE.test(bare)) {
        tags.push(bare);
        continue;
      }
      let dst = dstRaw.replace(/^refs\/heads\//, '');
      if (dst === 'HEAD' && branch !== undefined) dst = branch;
      if (colon === 0 && dst !== 'main') continue;
      targets.push(dst);
    }
    if (targets.includes('main')) {
      return block('main only changes through squash-merged pull requests; push a feature branch.');
    }
    const issues = [
      ...(flags.bools.has('delete') ? [] : targets.flatMap((t) => lintBranchName(t))),
      ...(flags.bools.has('delete') ? [] : tags.flatMap((t) => lintTagName(t))),
    ];
    if (issues.length) return formatIssues('push', issues);
  }

  if (sub === 'config') {
    const pos = args.filter((t) => !t.value.startsWith('-')).map((t) => t.value);
    const flagSet = new Set(args.filter((t) => t.value.startsWith('-')).map((t) => t.value.split('=')[0]));
    const verbs = ['get', 'set', 'unset', 'list', 'rename-section', 'remove-section', 'edit'];
    const verb = verbs.includes(pos[0]) ? pos[0] : undefined;
    const keys = verb ? pos.slice(1) : pos;
    const sectionOp =
      verb === 'rename-section' || verb === 'remove-section' ||
      flagSet.has('--rename-section') || flagSet.has('--remove-section');
    if (sectionOp && keys.some((k) => /^(core|alias|include|includeif)(\.|$)/i.test(k))) {
      return block(`git config sections "${keys.join(' ')}" hold the hook settings and aliases; ask the user.`);
    }
    if (verb === 'edit' || flagSet.has('--edit') || flagSet.has('-e')) {
      return block('editing git config interactively is not allowed here; ask the user.');
    }
    const key = keys[0];
    if (key !== undefined && SENSITIVE_CONFIG_RE.test(key)) {
      const reading =
        verb === 'get' || verb === 'list' ||
        ['--get', '--get-all', '--get-regexp', '-l', '--list'].some((f) => flagSet.has(f));
      const removing = verb === 'unset' || ['--unset', '--unset-all'].some((f) => flagSet.has(f));
      const value = keys[1];
      if (/^core\.hookspath$/i.test(key)) {
        if (removing || (!reading && value !== undefined && posix.normalize(value) !== '.githooks')) {
          return block('core.hooksPath must stay ".githooks" in this repository.');
        }
      } else if (!reading && (removing || value !== undefined)) {
        return block(`setting "${key}" can redefine git commands or load other config; ask the user to do it.`);
      }
    }
  }

  if ((sub === 'restore' || sub === 'checkout') && args.some((t) => t.value === '--' || t.value.startsWith('--source'))) {
    const dash = args.findIndex((t) => t.value === '--');
    const paths = dash >= 0 ? args.slice(dash + 1) : args.filter((t) => !t.value.startsWith('-'));
    const hit = touchesProtected(ctx, paths);
    if (hit) return block(`"${hit}" is part of the format harness; ask the user before restoring it from another revision.`);
  }

  if (sub === 'rm' || sub === 'mv') {
    const hit = touchesProtected(ctx, args.filter((t) => !t.value.startsWith('-')));
    if (hit) return block(`"${hit}" is part of the format harness; ask the user before removing or moving it.`);
  }

  return null;
}

function checkGh(cmd: Token[], bodies: string[], ctx: GuardContext): string | null {
  const [, group, action] = cmd.map((t) => t.value);
  const args = cmd.slice(3);
  const commonValues: Record<string, string> = { '-R': 'repo', '--repo': 'repo' };

  if (group === 'api') {
    const values = cmd.slice(2).map((t) => t.value);
    const methodIdx = values.findIndex((v) => v === '-X' || v === '--method');
    const attached = values.find((v) => v.startsWith('--method=') || /^-X[A-Za-z]/.test(v));
    const fields = values.some((v) => /^(-f|-F|--field|--raw-field|--input)(=|$)/.test(v) || /^-[fF]./.test(v));
    const method = (
      methodIdx >= 0 ? values[methodIdx + 1] : attached ? attached.replace(/^--method=|^-X/, '') : fields ? 'POST' : 'GET'
    ).toUpperCase();
    const endpoint = values.find((v) => !v.startsWith('-'));
    if (endpoint === 'graphql') {
      if (values.some((v) => /\bmutation\b/.test(v))) return block('GraphQL mutations are not allowed here; ask the user.');
      return null;
    }
    if (method !== 'GET') {
      return block(`gh api ${method} can change repository settings or data; only GET is allowed here. Ask the user.`);
    }
    return null;
  }

  const writes: Record<string, string[]> = {
    repo: ['edit', 'delete', 'rename', 'archive', 'unarchive'],
    secret: ['set', 'delete', 'remove'],
    variable: ['set', 'delete'],
    workflow: ['enable', 'disable', 'run'],
    run: ['cancel', 'rerun', 'delete'],
    release: ['create', 'edit', 'delete', 'delete-asset', 'upload'],
    ruleset: [],
    cache: ['delete'],
  };
  if (group !== undefined && action !== undefined && writes[group]?.includes(action)) {
    return block(`gh ${group} ${action} changes repository settings or published data; ask the user.`);
  }

  if (group === 'pr' && (action === 'create' || action === 'edit')) {
    const flags = parseFlags(
      args,
      {
        ...commonValues,
        '-t': 'title', '--title': 'title', '-b': 'body', '--body': 'body', '-F': 'bodyFile', '--body-file': 'bodyFile',
        '-B': 'x', '--base': 'x', '-H': 'x', '--head': 'x', '-a': 'x', '--assignee': 'x', '-l': 'x', '--label': 'x',
        '-m': 'x', '--milestone': 'x', '-p': 'x', '--project': 'x', '-r': 'x', '--reviewer': 'x', '--recover': 'x',
        '--add-assignee': 'x', '--remove-assignee': 'x', '--add-label': 'x', '--remove-label': 'x',
        '--add-project': 'x', '--remove-project': 'x', '--add-reviewer': 'x', '--remove-reviewer': 'x',
        '-T': 'template', '--template': 'template',
      },
      {
        '-f': 'fill', '--fill': 'fill', '--fill-first': 'fill', '--fill-verbose': 'fill',
        '-w': 'web', '--web': 'web', '-e': 'editor', '--editor': 'editor',
      },
    );
    for (const b of ['fill', 'web', 'editor']) {
      if (flags.bools.has(b)) return block(`gh pr ${action} --${b} bypasses the format check; pass --title and --body-file.`);
    }
    if (flags.values.has('template')) return block('pass the filled-in body with --body-file instead of --template.');
    const issues: Issue[] = [];
    const titleTok = flags.values.get('title');
    const title = titleTok ? resolveText(titleTok, bodies) : undefined;
    if (titleTok && title === undefined) issues.push('cannot read the title; pass it as a literal string');
    if (title !== undefined) issues.push(...lintPrTitle(title));
    if (action === 'create' && !titleTok) issues.push('pass --title "type(scope): subject"');
    const body = readTextArg(flags, 'body', 'bodyFile', cmd, bodies, ctx);
    if (body.error) issues.push(`PR body: ${body.error}`);
    if (body.text !== undefined) issues.push(...lintPrBody(body.text, ctx.template, { title }));
    if (action === 'create' && !body.given) issues.push('pass the body with --body-file, following .github/pull_request_template.md');
    return issues.length ? formatIssues('pull request', issues) : null;
  }

  if (group === 'pr' && action === 'merge') {
    const flags = parseFlags(
      args,
      {
        ...commonValues,
        '-t': 'subject', '--subject': 'subject', '-b': 'body', '--body': 'body', '-F': 'bodyFile', '--body-file': 'bodyFile',
        '--match-head-commit': 'x', '-A': 'x', '--author-email': 'x',
      },
      {
        '-s': 'squash', '--squash': 'squash', '-m': 'merge', '--merge': 'merge', '-r': 'rebase', '--rebase': 'rebase',
        '--admin': 'admin',
      },
    );
    if (flags.bools.has('admin')) return block('--admin skips required checks.');
    if (flags.bools.has('merge') || flags.bools.has('rebase') || !flags.bools.has('squash')) {
      return block('pull requests are squash-merged only; use `gh pr merge --squash`.');
    }
    const files = ctx.prFiles(flags.positionals[0]?.value);
    if (files === undefined) return block('could not list the files of this pull request, so it cannot be merged here.');
    const harness = files.find((f) => protectedTarget(ctx.root, ctx.root, f));
    if (harness) {
      return block(`this pull request changes "${harness}", part of the format harness; a person must review and merge it.`);
    }
    const issues: Issue[] = [];
    const subj = flags.values.get('subject');
    if (subj) {
      const text = resolveText(subj, bodies);
      if (text === undefined) issues.push('cannot read --subject; pass it as a literal string');
      else issues.push(...lintHeader(text, { label: 'merge subject' }));
    }
    const body = readTextArg(flags, 'body', 'bodyFile', cmd, bodies, ctx);
    if (body.error) issues.push(`merge body: ${body.error}`);
    if (body.text !== undefined) {
      issues.push(
        ...findNonLatin(body.text, 'merge body'),
        ...findTrailers(`x\n\n${body.text}`, 'merge body'),
        ...lintBodyLength(body.text, 'merge body'),
      );
      body.text.split('\n').forEach((line, n) => {
        if (line.length > MAX_BODY_LINE_LENGTH && !/https?:\/\//.test(line)) {
          issues.push(`merge body line ${n + 1} is ${line.length} characters; wrap at ${MAX_BODY_LINE_LENGTH}`);
        }
      });
    }
    return issues.length ? formatIssues('squash merge', issues) : null;
  }

  return null;
}

function redirectTargets(cmd: Token[]): Token[] {
  const targets: Token[] = [];
  for (let i = 0; i < cmd.length; i++) {
    const v = cmd[i].value;
    if (/^\d?>>?\|?$/.test(v) || v === '&>' || v === '&>>') {
      if (cmd[i + 1]) targets.push(cmd[i + 1]);
    } else {
      const m = /^(?:\d?>>?|&>>?)(.+)$/.exec(v);
      if (m && !m[1].startsWith('&')) targets.push({ ...cmd[i], value: m[1] });
    }
  }
  return targets;
}

function checkFileCommand(name: string, cmd: Token[], ctx: GuardContext): string | null {
  const harness = (hit: string) =>
    block(`"${hit}" is part of the format harness or git internals; ask the user before changing it.`);
  const redirected = touchesProtected(ctx, redirectTargets(cmd).filter((t) => t.value !== '/dev/null'));
  if (redirected) return harness(redirected);

  const words = cmd.slice(1).filter((t) => !/^\d?>>?|^&>/.test(t.value));
  const positionals = words.filter((t) => !t.value.startsWith('-'));
  if (['rm', 'unlink', 'rmdir', 'shred', 'truncate'].includes(name) || name === 'mv') {
    const hit = touchesProtected(ctx, positionals);
    if (hit) return harness(hit);
  }
  if (['cp', 'install', 'ln', 'rsync'].includes(name)) {
    const dst = positionals.at(-1);
    const hit = dst ? touchesProtected(ctx, [dst]) : undefined;
    if (hit) return harness(hit);
  }
  if (name === 'tee') {
    const hit = touchesProtected(ctx, positionals);
    if (hit) return harness(hit);
  }
  if (name === 'dd') {
    const of = words.find((t) => t.value.startsWith('of='));
    const hit = of ? touchesProtected(ctx, [{ ...of, value: of.value.slice(3) }]) : undefined;
    if (hit) return harness(hit);
  }
  if ((name === 'sed' || name === 'perl') && words.some((t) => /^-[a-zA-Z]*i/.test(t.value) || t.value.startsWith('--in-place'))) {
    const hit = touchesProtected(ctx, positionals.slice(1));
    if (hit) return harness(hit);
  }
  if (name === 'find' && words.some((t) => ['-delete', '-exec', '-execdir', '-ok'].includes(t.value))) {
    const roots = words.slice(0, Math.max(1, words.findIndex((t) => t.value.startsWith('-')))).filter((t) => !t.value.startsWith('-'));
    const hit = touchesProtected(ctx, roots.length ? roots : [{ ...cmd[0], value: '.' }]);
    if (hit) return harness(hit);
  }
  if (name === 'chmod') {
    const modeToken = words.find((t) => /^[-+=]?[ugoa]*[-+=][rwxXst]+$|^[0-7]{3,4}$/.test(t.value))?.value;
    const paths = words.filter((t) => !t.value.startsWith('-') && t.value !== modeToken);
    const hit = touchesProtected(ctx, paths);
    if (hit && modeToken !== undefined && !/^[ugoa]*\+[rwx]*x/.test(modeToken) && !/^[0-7]*[1357][0-7]{0,2}$/.test(modeToken)) {
      return block(`"${hit}" must stay executable.`);
    }
  }
  return null;
}

function heredocWrite(cmd: Token[], bodies: string[]): { path: string; body: string } | undefined {
  if (posix.basename(cmd[0].value) !== 'cat') return undefined;
  let path: string | undefined;
  let body: string | undefined;
  for (let i = 1; i < cmd.length; i++) {
    const v = cmd[i].value;
    const ref = HEREDOC_REF_RE.exec(v);
    if (ref) body = bodies[Number(ref[1])];
    else if (v === '>' && cmd[i + 1]) path = cmd[++i].value;
    else if (v.startsWith('>') && v.length > 1) path = v.slice(1);
  }
  return path !== undefined && body !== undefined ? { path, body } : undefined;
}

function evaluateText(command: string, outer: GuardContext, depth: number): string | null {
  if (depth > MAX_DEPTH) return block('commands are nested too deeply to check.');
  const { text, bodies } = extractHeredocs(command);
  const written = new Map<string, string>();
  let cwd = outer.cwd;
  for (const raw of rawCommands(tokenize(text))) {
    const ctx: GuardContext = { ...outer, cwd, readFile: (path) => written.get(path) ?? outer.readFile(path) };
    if (raw.some((t) => GIT_CONFIG_ENV_RE.test(t.value))) {
      return block('GIT_CONFIG_* variables can override the hook settings; ask the user.');
    }
    for (const t of raw) {
      for (const inner of substitutions(t.value)) {
        const r = evaluateText(inner, ctx, depth + 1);
        if (r) return r;
      }
    }
    const cmd = stripPrefixes(raw);
    if (cmd.length === 0) continue;
    const name = posix.basename(cmd[0].value);
    if (name === 'cd') {
      cwd = resolve(cwd, cmd[1]?.value ?? process.env.HOME ?? '/');
      continue;
    }
    if (SHELLS.has(name)) {
      const flag = cmd.findIndex((t, i) => i > 0 && /^-[a-zA-Z]*c[a-zA-Z]*$/.test(t.value));
      if (flag > 0 && cmd[flag + 1]) {
        const r = evaluateText(cmd[flag + 1].value, ctx, depth + 1);
        if (r) return r;
        continue;
      }
    }
    if (name === 'eval') {
      const r = evaluateText(cmd.slice(1).map((t) => t.value).join(' '), ctx, depth + 1);
      if (r) return r;
      continue;
    }
    const write = heredocWrite(cmd, bodies);
    if (write) written.set(resolve(cwd, write.path), write.body);
    const result =
      name === 'git' ? checkGit(cmd, ctx) :
      name === 'gh' ? checkGh(cmd, bodies, ctx) :
      checkFileCommand(name, cmd, ctx);
    if (result) return result;
  }
  return null;
}

export function evaluate(command: string, ctx: GuardContext): string | null {
  return evaluateText(command, ctx, 0);
}
