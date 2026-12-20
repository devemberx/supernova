import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { autoInvoke, readCatalog, renderCatalog } from './catalog.ts';

const sha = 'a1b2c3d'.padEnd(40, '0');

function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'supernova-catalog-'));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

const source = (url: string, path: string | undefined, summary: string, license = 'MIT', patches: string[] = []) => ({
  url,
  commit: sha,
  path,
  license,
  summary,
  patches,
});

test('groups skills by upstream repository, with the summary right after the skill', () => {
  const root = tree({
    'docs/skills/unslop/SKILL.md': '---\nname: unslop\ndisable-model-invocation: true\n---\nbody',
    'docs/sources.json': JSON.stringify({
      unslop: source('https://github.com/cursor/plugins', 'pstack/skills/unslop', 'Cut AI tells from any writing.'),
    }),
    'debugging/skills/tdd/SKILL.md': '---\nname: tdd\n---',
    'debugging/sources.json': JSON.stringify({
      tdd: source('https://github.com/cursor/plugins.git', 'pstack/skills/tdd', 'Red, green | refactor.', 'Apache-2.0', [
        'Drop the pstack: prefix',
        'Use Claude Code tool names',
      ]),
    }),
    'data/skills/csv/SKILL.md': '---\nname: csv\n---',
    'data/sources.json': JSON.stringify({ csv: source('https://gitlab.com/a/b', undefined, 'Read CSV files.') }),
  });
  const md = renderCatalog(readCatalog(root));
  assert.match(md, /^## \[cursor\/plugins\]\(https:\/\/github\.com\/cursor\/plugins\)$/m);
  assert.match(md, /^## \[gitlab\.com\/a\/b\]\(https:\/\/gitlab\.com\/a\/b\)$/m);
  assert.match(md, /^\| Skill \| Summary \| Bundle \| Commit \| Auto-invoke \| Local patches \| License \|$/m);
  assert.match(
    md,
    /^\| \[unslop\]\(https:\/\/github\.com\/cursor\/plugins\/tree\/a1b2c3d0{33}\/pstack\/skills\/unslop\) \| Cut AI tells from any writing\. \| docs \| `a1b2c3d` \| no \| none \| MIT \|$/m,
  );
  assert.match(md, /^\| \[tdd\]\(\S+\) \| Red, green \\\| refactor\. \| debugging \| `a1b2c3d` \| yes \| Drop the pstack: prefix<br>Use Claude Code tool names \| Apache-2\.0 \|$/m);
  assert.match(md, /^\| csv \| Read CSV files\. \| data \| `a1b2c3d` \| yes \| none \| MIT \|$/m);
  assert.ok(md.indexOf('## [cursor/plugins]') < md.indexOf('## [gitlab.com/a/b]'));
  assert.ok(md.indexOf('[tdd]') < md.indexOf('[unslop]'));
  assert.equal(md.match(/^## /gm)?.length, 2);
});

test('auto-invoke follows disable-model-invocation in the front matter', () => {
  assert.equal(autoInvoke('---\nname: x\n---'), true);
  assert.equal(autoInvoke('---\nname: x\ndisable-model-invocation: true\n---'), false);
  assert.equal(autoInvoke("---\ndisable-model-invocation: 'true'\n---"), false);
  assert.equal(autoInvoke('---\r\nname: x\r\ndisable-model-invocation: true\r\n---'), false);
  assert.equal(autoInvoke('---\ndisable-model-invocation: false\n---'), true);
  assert.equal(autoInvoke('---\nname: x\n---\ndisable-model-invocation: true'), true);
  assert.equal(autoInvoke('no front matter'), true);
});

test('an empty plugins folder renders a placeholder', () => {
  assert.match(renderCatalog([]), /^No skills yet\.$/m);
  assert.deepEqual(readCatalog(join(tmpdir(), 'does-not-exist-supernova')), []);
});
