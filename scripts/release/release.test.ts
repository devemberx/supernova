import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bumpOf, compareVersions, parseTag, previousRelease, releaseNotes, requiredBump, verifyRelease } from './release.ts';

const c = (subject: string, sha = 'a1b2c3d4e5') => ({ sha, subject });

test('parses bundle tags', () => {
  assert.deepEqual(parseTag('docs@v1.2.0'), { bundle: 'docs', version: '1.2.0' });
  assert.deepEqual(parseTag('data-analysis@v0.1.0-rc.1'), { bundle: 'data-analysis', version: '0.1.0-rc.1' });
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
  assert.equal(requiredBump([c('fix(docs/unslop): typo'), c('sync(docs/unslop): upstream a -> b')]), 'patch');
  assert.equal(requiredBump([c('feat(docs): add unslop skill')]), 'minor');
  assert.equal(requiredBump([c('remove(docs/old): drop it')]), 'major');
  assert.equal(requiredBump([c('fix(docs)!: rename trigger')]), 'major');
});

const base = { manifestVersion: '1.3.0', previousVersion: '1.2.0', commits: [c('feat(docs): add x')], onMain: true };

test('verifies a release', () => {
  assert.deepEqual(verifyRelease({ ...base, tag: 'docs@v1.3.0' }), []);
  assert.deepEqual(verifyRelease({ ...base, tag: 'docs@v0.1.0', previousVersion: undefined, manifestVersion: '0.1.0' }), []);
  assert.match(verifyRelease({ ...base, tag: 'v1.3.0' }).join(), /<bundle>@v1.2.3/);
  assert.match(verifyRelease({ ...base, tag: 'docs@v1.3.0', onMain: false }).join(), /commit on main/);
  assert.match(verifyRelease({ ...base, tag: 'docs@v1.3.0', manifestVersion: '1.2.9' }).join(), /plugin.json version/);
  assert.match(verifyRelease({ ...base, tag: 'docs@v1.3.0', manifestVersion: undefined }).join(), /missing/);
  assert.match(verifyRelease({ ...base, tag: 'docs@v1.2.1', manifestVersion: '1.2.1' }).join(), /need a minor bump/);
  assert.match(verifyRelease({ ...base, tag: 'docs@v1.1.0', manifestVersion: '1.1.0' }).join(), /greater than/);
  assert.match(verifyRelease({ ...base, tag: 'docs@v1.3.0', commits: [] }).join(), /nothing in plugins\/docs changed/);
});

test('builds grouped release notes', () => {
  const notes = releaseNotes(
    'docs@v2.0.0',
    'docs@v1.3.0',
    [
      c('feat(docs/unslop): add unslop skill', '1111111aaaa'),
      c('remove(docs/old): drop old skill', '2222222bbbb'),
      c('sync(docs/unslop): upstream a -> b', '3333333cccc'),
      c('docs: typo in readme', '4444444dddd'),
    ],
    'devemberx/supernova',
  );
  assert.match(notes, /### Breaking changes\n\n- \*\*old\*\*: drop old skill \(2222222\)/);
  assert.match(notes, /### Added\n\n- \*\*unslop\*\*: add unslop skill \(1111111\)/);
  assert.match(notes, /### Upstream sync/);
  assert.doesNotMatch(notes, /typo in readme/);
  assert.match(notes, /compare\/docs%40v1\.3\.0\.\.\.docs%40v2\.0\.0/);
  assert.match(releaseNotes('docs@v0.1.0', undefined, []), /First release of the \*\*docs\*\* bundle/);
});

test('previous release ignores unpublished tags and other bundles', () => {
  const tags = ['docs@v0.1.0', 'docs@v0.1.1', 'data@v0.9.0', 'docs@v0.2.0'];
  assert.equal(previousRelease('docs@v0.2.0', tags), 'docs@v0.1.1');
  assert.equal(previousRelease('docs@v0.2.0', tags, new Set(['docs@v0.1.0', 'data@v0.9.0'])), 'docs@v0.1.0');
  assert.equal(previousRelease('docs@v0.1.0', tags, new Set()), undefined);
});
