import { posix, relative, resolve } from 'node:path';
import {
  findNonLatin,
  findTrailers,
  formatIssues,
  lintBranchName,
  lintHeader,
  lintPrBody,
  lintPrTitle,
  type Issue,
  type PrTemplate,
} from './rules.ts';

export interface GuardContext {
  cwd: string;
  root: string;
  template: PrTemplate;
  readFile(path: string): string | undefined;
  currentBranch(): string | undefined;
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
const RELEASE_TAG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*@v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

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

function simpleCommands(tokens: Token[]): Token[][] {
  const out: Token[][] = [[]];
  for (const t of tokens) {
    if (t.op) out.push([]);
    else out[out.length - 1].push(t);
  }
  return out
    .map((cmd) => {
      let i = 0;
      while (i < cmd.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(cmd[i].value)) i++;
      while (i < cmd.length && ['env', 'sudo', 'command', 'nohup', 'time'].includes(cmd[i].value)) i++;
      return cmd.slice(i);
    })
    .filter((cmd) => cmd.length > 0);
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

function touchesProtected(ctx: GuardContext, paths: Token[]): string | undefined {
  for (const p of paths) {
    const rel = repoPath(ctx, p.value);
    const hit = PROTECTED_PATHS.find((prot) => rel === prot || rel.startsWith(`${prot}/`));
    if (hit) return rel;
  }
  return undefined;
}

const block = (msg: string) => `Blocked by the supernova guard: ${msg}`;

function checkHooksPathAssignment(value: string): string | null {
  const m = /^core\.hookspath=(.*)$/i.exec(value);
  if (m && m[1] !== '.githooks') return block('core.hooksPath must stay ".githooks" in this repository.');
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

function checkGit(cmd: Token[], ctx: GuardContext): string | null {
  let i = 1;
  while (i < cmd.length && cmd[i].value.startsWith('-')) {
    const v = cmd[i].value;
    if (v === '-c') {
      const r = checkHooksPathAssignment(cmd[i + 1]?.value ?? '');
      if (r) return r;
      i += 2;
    } else if (/^--config-env=core\.hookspath=/i.test(v)) {
      return block('core.hooksPath must stay ".githooks" in this repository.');
    } else if (['-C', '--git-dir', '--work-tree', '--namespace'].includes(v)) {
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
    if (refspecs.length === 0 && branch !== undefined && !flags.bools.has('tags')) targets.push(branch);
    for (const spec of refspecs) {
      const bare = spec.replace(/^\+/, '');
      if (bare.startsWith(':') || bare.includes('refs/tags/') || RELEASE_TAG_RE.test(bare)) {
        if (/^:(refs\/heads\/)?main$/.test(bare)) targets.push('main');
        continue;
      }
      let dst = bare.split(':').pop()!.replace(/^refs\/heads\//, '');
      if (dst === 'HEAD' && branch !== undefined) dst = branch;
      targets.push(dst);
    }
    if (targets.includes('main')) {
      return block('main only changes through squash-merged pull requests; push a feature branch.');
    }
    if (!flags.bools.has('delete')) {
      const issues = targets.flatMap((t) => lintBranchName(t));
      if (issues.length) return formatIssues('branch name', issues);
    }
  }

  if (sub === 'config') {
    const pos = args.filter((t) => !t.value.startsWith('-')).map((t) => t.value);
    const flagSet = new Set(args.filter((t) => t.value.startsWith('-')).map((t) => t.value.split('=')[0]));
    const keyIdx = pos.findIndex((p) => p.toLowerCase() === 'core.hookspath');
    if (keyIdx >= 0) {
      const verb = ['get', 'set', 'unset', 'list'].includes(pos[0]) ? pos[0] : undefined;
      const reading =
        verb === 'get' || verb === 'list' ||
        ['--get', '--get-all', '--get-regexp', '-l', '--list'].some((f) => flagSet.has(f));
      const removing = verb === 'unset' || ['--unset', '--unset-all', '--remove-section', '--edit', '-e'].some((f) => flagSet.has(f));
      const value = pos[keyIdx + 1];
      if (removing || (!reading && value !== undefined && value !== '.githooks')) {
        return block('core.hooksPath must stay ".githooks" in this repository.');
      }
    }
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
      issues.push(...findNonLatin(body.text, 'merge body'), ...findTrailers(`x\n\n${body.text}`, 'merge body'));
    }
    return issues.length ? formatIssues('squash merge', issues) : null;
  }

  if (group === 'release' && (action === 'create' || action === 'edit')) {
    const flags = parseFlags(
      args,
      {
        ...commonValues,
        '-n': 'notes', '--notes': 'notes', '-F': 'notesFile', '--notes-file': 'notesFile', '-t': 'title', '--title': 'title',
        '--target': 'x', '--discussion-category': 'x', '--notes-start-tag': 'x', '--tag': 'tag',
      },
      {},
    );
    const issues: Issue[] = [];
    const tag = action === 'create' ? flags.positionals[0]?.value : flags.values.get('tag')?.value;
    if (action === 'create' && !tag) issues.push('pass the tag, e.g. "docs@v1.2.0"');
    if (tag !== undefined && !RELEASE_TAG_RE.test(tag)) issues.push(`tag "${tag}" must look like "<bundle>@v1.2.3"`);
    const titleTok = flags.values.get('title');
    if (titleTok) {
      const t = resolveText(titleTok, bodies);
      if (t === undefined) issues.push('cannot read --title; pass it as a literal string');
      else issues.push(...findNonLatin(t, 'release title'));
    }
    const notes = readTextArg(flags, 'notes', 'notesFile', cmd, bodies, ctx);
    if (notes.error) issues.push(`release notes: ${notes.error}`);
    if (notes.text !== undefined) issues.push(...findNonLatin(notes.text, 'release notes'));
    return issues.length ? formatIssues('release', issues) : null;
  }

  return null;
}

function checkFileCommand(name: string, cmd: Token[], ctx: GuardContext): string | null {
  const args = cmd.slice(1).filter((t) => !t.value.startsWith('-') || /^[-+=]?[ugoa]*[-+=][rwxXst]+$/.test(t.value));
  if (name === 'rm' || name === 'mv' || name === 'unlink') {
    const hit = touchesProtected(ctx, args);
    if (hit) return block(`"${hit}" is part of the format harness; ask the user before removing or moving it.`);
  }
  if (name === 'chmod') {
    const [mode, ...paths] = args.map((t) => t.value);
    const hit = touchesProtected(
      ctx,
      paths.map((value) => ({ value, op: false, dollar: false })),
    );
    if (hit && mode !== undefined && !/^[ugoa]*\+[rwx]*x/.test(mode) && !/^[0-7]*[1357][0-7]{0,2}$/.test(mode)) {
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

export function evaluate(command: string, outer: GuardContext): string | null {
  const { text, bodies } = extractHeredocs(command);
  const written = new Map<string, string>();
  const ctx: GuardContext = {
    ...outer,
    readFile: (path) => written.get(path) ?? outer.readFile(path),
  };
  for (const cmd of simpleCommands(tokenize(text))) {
    const write = heredocWrite(cmd, bodies);
    if (write) written.set(resolve(ctx.cwd, write.path), write.body);
    const name = posix.basename(cmd[0].value);
    const result =
      name === 'git' ? checkGit(cmd, ctx) :
      name === 'gh' ? checkGh(cmd, bodies, ctx) :
      checkFileCommand(name, cmd, ctx);
    if (result) return result;
  }
  return null;
}
