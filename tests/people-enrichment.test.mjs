import assert from 'node:assert/strict';
import test from 'node:test';

import {
  GITHUB_HANDLE,
  PEOPLE_JSON_URL,
  enrichPerson,
  handleFromUrl,
  lastSegment,
  loadPeopleIndex,
  resolveImage,
  stripHtml,
} from '../scripts/lib/people-enrichment.mjs';

test('GITHUB_HANDLE accepts account names and rejects anything path-like', () => {
  for (const ok of ['a', 'octo-cat', 'A1', 'x'.repeat(39)]) {
    assert.ok(GITHUB_HANDLE.test(ok), ok);
  }
  for (const bad of [
    '',
    '-a',
    'a-',
    'a--b',
    'a/b',
    'a.b',
    'a?b',
    'x'.repeat(40),
  ]) {
    assert.ok(!GITHUB_HANDLE.test(bad), bad);
  }
});

test('handleFromUrl trusts only a parsed github.com host', () => {
  assert.equal(handleFromUrl('https://github.com/octocat'), 'octocat');
  assert.equal(handleFromUrl('http://www.github.com/octocat/'), 'octocat');
  assert.equal(handleFromUrl('https://github.com/octo%20cat'), 'octo cat');
  assert.equal(handleFromUrl('https://github.com/%E0%A4%A'), '%E0%A4%A');
  assert.equal(handleFromUrl('https://notgithub.com/octocat'), null);
  assert.equal(
    handleFromUrl('https://evil.example/?u=github.com/octocat'),
    null,
  );
  assert.equal(handleFromUrl('https://github.com@evil.example/victim'), null);
  assert.equal(handleFromUrl('ftp://github.com/octocat'), null);
  assert.equal(handleFromUrl('https://github.com/'), null);
  assert.equal(handleFromUrl('not a url'), null);
  assert.equal(handleFromUrl(''), null);
});

test('lastSegment takes the trailing path segment and tolerates junk', () => {
  assert.equal(
    lastSegment('https://www.linkedin.com/in/ada-lovelace/'),
    'ada-lovelace',
  );
  assert.equal(lastSegment('https://twitter.com/ada'), 'ada');
  assert.equal(lastSegment('https://twitter.com/'), null);
  assert.equal(lastSegment('nope'), null);
  assert.equal(lastSegment(null), null);
});

test('stripHtml flattens block boundaries into spaces and drops tags', () => {
  assert.equal(stripHtml('<p>One.</p><p>Two<br/>three</p>'), 'One. Two three');
  assert.equal(stripHtml('<a href="x">link</a>  text'), 'link text');
  assert.equal(stripHtml(''), '');
  assert.equal(stripHtml(undefined), '');
});

test('loadPeopleIndex keys records by lowercased handle and skips the unparseable', async () => {
  const index = await loadPeopleIndex(async (url) => {
    assert.equal(url, PEOPLE_JSON_URL);
    return {
      ok: true,
      json: async () => [
        { name: 'Ada', github: 'https://github.com/Ada' },
        { name: 'Nobody', github: 'https://evil.example/ada' },
        { name: 'Blank' },
      ],
    };
  });
  assert.deepEqual([...index.keys()], ['ada']);
  assert.equal(index.get('ada').name, 'Ada');
});

test('loadPeopleIndex throws on a failed response', async () => {
  await assert.rejects(
    loadPeopleIndex(async () => ({ ok: false, status: 502 })),
    /cncf\/people returned 502/,
  );
});

test('resolveImage prefers upstream, then the previous, curated and GitHub avatars', () => {
  const warnings = [];
  const warn = (m) => warnings.push(m);
  const base = {
    name: 'Ada',
    github: 'ada',
    previous: {},
    fallbackImages: {},
    warn,
  };
  assert.equal(
    resolveImage({ ...base, profile: { image: 'ada.jpg' } }),
    'https://raw.githubusercontent.com/cncf/people/main/images/ada.jpg',
  );
  assert.equal(
    resolveImage({
      ...base,
      profile: { image: 'https://avatars.githubusercontent.com/u/1' },
    }),
    'https://avatars.githubusercontent.com/u/1',
  );
  assert.equal(
    resolveImage({
      ...base,
      profile: { image: 'https://evil.example/a.png' },
      previous: { image: 'https://github.com/old.png' },
    }),
    'https://github.com/old.png',
  );
  assert.deepEqual(warnings, [
    'cncf/people image for Ada is not an https URL on an allowed host, ignoring: "https://evil.example/a.png"',
  ]);
  assert.equal(
    resolveImage({
      ...base,
      profile: null,
      fallbackImages: { Ada: 'https://github.com/curated.png' },
    }),
    'https://github.com/curated.png',
  );
  assert.equal(
    resolveImage({ ...base, profile: {} }),
    'https://github.com/ada.png',
  );
  assert.equal(resolveImage({ ...base, github: null, profile: null }), '');
  // A javascript: value has a scheme, so it goes to the host gate, not the mirror base.
  assert.equal(
    resolveImage({ ...base, profile: { image: 'javascript:alert(1)' } }),
    'https://github.com/ada.png',
  );
  assert.equal(warnings.length, 2);
});

test('enrichPerson keeps curated fields authoritative and falls back in order', () => {
  const entry = {
    name: 'Ada',
    company: 'Curated Co',
    role: 'Chair',
    github: 'ada',
    linkedin: null,
    twitter: null,
    blog: '',
  };
  const profile = {
    company: 'Upstream Co',
    bio: '<p>Pioneer</p>',
    location: 'London',
    image: 'ada.jpg',
    linkedin: 'https://www.linkedin.com/in/ada-l',
    twitter: 'https://twitter.com/ada_t',
    website: 'https://ada.example',
  };
  assert.deepEqual(enrichPerson({ entry, profile }), {
    name: 'Ada',
    company: 'Curated Co',
    role: 'Chair',
    bio: 'Pioneer',
    location: 'London',
    image: 'https://raw.githubusercontent.com/cncf/people/main/images/ada.jpg',
    github: 'ada',
    linkedin: 'ada-l',
    twitter: 'ada_t',
    blog: 'https://ada.example',
  });

  const previous = {
    name: 'Old Ada',
    company: 'Old Co',
    role: 'Old Role',
    bio: 'Old bio',
    location: 'Old town',
    image: 'https://github.com/old.png',
    linkedin: 'old-l',
    twitter: 'old-t',
    blog: 'https://old.example',
  };
  assert.deepEqual(
    enrichPerson({
      entry: { name: '', company: '', role: '', github: null },
      profile: null,
      previous,
    }),
    { ...previous, github: null },
  );

  const bare = enrichPerson({
    entry: { name: 'New', company: '', role: '', github: 'new' },
    profile: null,
  });
  assert.equal(bare.role, null);
  assert.equal(bare.company, '');
  assert.equal(bare.bio, '');
  assert.equal(bare.image, 'https://github.com/new.png');
  assert.equal(bare.linkedin, null);
  assert.equal(bare.blog, '');
});
