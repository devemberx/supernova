import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bumpOf, compareVersions, parseTag, previousRelease, releaseNotes, requiredBump, verifyRelease } from './release.ts';

const c = (subject: string, sha = 'a1b2c3d4e5') => ({ sha, subject });

test('parses plugin tags', () => {
  assert.deepEqual(parseTag('stardust@v1.2.0'), { plugin: 'stardust', version: '1.2.0' });
  assert.deepEqual(parseTag('stardust@v0.1.0-rc.1'), { plugin: 'stardust', version: '0.1.0-rc.1' });
  assert.equal(parseTag('v1.2.0'), undefined);
});

test('compares versions and detects the bump', () => {
  assert.ok(compareVersions('1.2.0', '1.10.0') < 0);
  assert.ok(compareVersions('1.0.0', '1.0.0-rc.1') > 0);
  assert.equal(bumpOf('1.2.3', '2.0.0'), 'major');
  assert.equal(bumpOf('1.2.3', '1.3.0'), 'minor');
  assert.equal(bumpOf('1.2.3', '1.2.4'), 'patch');
  assert.equal(bumpOf('1.2.3', '1.2.3'), undefined);
  assert.equal(bumpOf('1.2.3', '1.2.2'), undefined);
});

test('required bump follows commit types', () => {
  assert.equal(requiredBump([c('fix(unslop): typo'), c('sync(unslop): upstream a -> b')]), 'patch');
  assert.equal(requiredBump([c('feat(unslop): add from pstack')]), 'minor');
  assert.equal(requiredBump([c('remove(old): drop it')]), 'major');
  assert.equal(requiredBump([c('fix(unslop)!: rename trigger')]), 'major');
});

const base = {
  manifestName: 'stardust',
  manifestVersion: '1.3.0',
  previousVersion: '1.2.0',
  commits: [c('feat(unslop): add from pstack')],
  onMain: true,
};

test('verifies a release', () => {
  assert.deepEqual(verifyRelease({ ...base, tag: 'stardust@v1.3.0' }), []);
  assert.deepEqual(verifyRelease({ ...base, tag: 'stardust@v0.1.0', previousVersion: undefined, manifestVersion: '0.1.0' }), []);
  assert.match(verifyRelease({ ...base, tag: 'v1.3.0' }).join(), /<plugin>@v1.2.3/);
  assert.match(verifyRelease({ ...base, tag: 'nova@v1.3.0' }).join(), /names "nova", but .claude-plugin\/plugin.json names "stardust"/);
  assert.match(verifyRelease({ ...base, tag: 'stardust@v1.3.0', onMain: false }).join(), /commit on main/);
  assert.match(verifyRelease({ ...base, tag: 'stardust@v1.3.0', manifestVersion: '1.2.9' }).join(), /plugin.json version/);
  assert.match(verifyRelease({ ...base, tag: 'stardust@v1.3.0', manifestVersion: undefined }).join(), /missing/);
  assert.match(verifyRelease({ ...base, tag: 'stardust@v1.2.1', manifestVersion: '1.2.1' }).join(), /need a minor bump/);
  assert.match(verifyRelease({ ...base, tag: 'stardust@v1.1.0', manifestVersion: '1.1.0' }).join(), /greater than/);
  assert.match(verifyRelease({ ...base, tag: 'stardust@v1.3.0', commits: [] }).join(), /nothing in the plugin changed/);
});

test('builds grouped release notes', () => {
  const notes = releaseNotes(
    'stardust@v2.0.0',
    'stardust@v1.3.0',
    [
      c('feat(unslop): add unslop skill', '1111111aaaa'),
      c('remove(old): drop old skill', '2222222bbbb'),
      c('sync(unslop): upstream a -> b', '3333333cccc'),
      c('docs: typo in readme', '4444444dddd'),
    ],
    'devemberx/supernova',
  );
  assert.match(notes, /### Breaking changes\n\n- \*\*old\*\*: drop old skill \(2222222\)/);
  assert.match(notes, /### Added\n\n- \*\*unslop\*\*: add unslop skill \(1111111\)/);
  assert.match(notes, /### Upstream sync/);
  assert.doesNotMatch(notes, /typo in readme/);
  assert.match(notes, /compare\/stardust%40v1\.3\.0\.\.\.stardust%40v2\.0\.0/);
  assert.match(releaseNotes('stardust@v0.1.0', undefined, []), /First release of \*\*stardust\*\*/);
});

test('previous release ignores unpublished tags and other plugins', () => {
  const tags = ['stardust@v0.1.0', 'stardust@v0.1.1', 'nova@v0.9.0', 'stardust@v0.2.0'];
  assert.equal(previousRelease('stardust@v0.2.0', tags), 'stardust@v0.1.1');
  assert.equal(previousRelease('stardust@v0.2.0', tags, new Set(['stardust@v0.1.0', 'nova@v0.9.0'])), 'stardust@v0.1.0');
  assert.equal(previousRelease('stardust@v0.1.0', tags, new Set()), undefined);
});
