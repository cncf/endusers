import assert from 'node:assert/strict';
import test from 'node:test';
import { runScriptWithFixtures } from './helpers.mjs';

const SCRIPT = 'validate-user-groups.mjs';
const SOURCE = 'https://github.com/cncf/tab/blob/main/gov.yaml';

const lead = (overrides = {}) => ({
  name: 'Ada Lovelace',
  company: 'Analytical Engines',
  role: 'Chair',
  bio: '',
  location: '',
  image: 'https://github.com/ada.png',
  github: 'ada',
  linkedin: null,
  twitter: null,
  blog: '',
  ...overrides,
});

const group = (overrides = {}) => ({
  slug: 'research',
  name: 'Research User Group',
  charter:
    'https://github.com/cncf/tab/blob/main/user-groups/research/CHARTER.md',
  website: {
    name: 'LFX Page',
    url: 'https://app.lfx.dev/foundation/groups/abc',
  },
  meetings: [
    {
      description: 'First Wednesday monthly',
      meetingUrl: 'https://zoom.us/j/123',
      notesUrl: null,
      recordingsUrl: 'https://www.youtube.com/playlist?list=abc',
    },
  ],
  contact: {
    slackChannel: 'ug-research',
    slackUrl: 'https://cloud-native.slack.com/archives/C1',
    mailingList: 'research@lists.cncf.io',
  },
  leads: [lead()],
  ...overrides,
});

const data = (overrides = {}) => ({
  fetchedAt: new Date().toISOString(),
  source: SOURCE,
  groups: [group()],
  ...overrides,
});

function run(payload, pages = ['research']) {
  return runScriptWithFixtures(SCRIPT, {
    'data/user-groups.json': JSON.stringify(payload),
    ...Object.fromEntries(
      pages.map((slug) => [
        `docs/community/user-groups/${slug}/index.md`,
        '# p',
      ]),
    ),
  });
}

function rejects(payload, pattern, pages) {
  const result = run(payload, pages);
  assert.equal(result.status, 1, `expected a failure, got:\n${result.stdout}`);
  assert.match(result.stderr, pattern);
}

test('accepts a well-formed file whose groups all have pages', () => {
  const result = run(data());
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Validated 1 user groups with 1 leads/);
});

test('accepts a group with no optional facts at all', () => {
  const sparse = group({
    charter: null,
    website: null,
    meetings: [],
    contact: { slackChannel: null, slackUrl: null, mailingList: null },
  });
  const result = run(data({ groups: [sparse] }));
  assert.equal(result.status, 0, result.stderr);
});

test('rejects a malformed or future fetchedAt and a foreign source', () => {
  rejects(data({ fetchedAt: 'yesterday' }), /strict ISO 8601/);
  rejects(
    data({ fetchedAt: new Date(Date.now() + 86_400_000).toISOString() }),
    /cannot be in the future/,
  );
  rejects(data({ source: 'https://example.com/gov.yaml' }), /source must be/);
});

test('rejects an empty, missing or duplicated group list', () => {
  rejects(data({ groups: [] }), /groups must be a non-empty array/);
  rejects(data({ groups: 'nope' }), /groups must be a non-empty array/);
  rejects(data({ groups: [group(), group()] }), /duplicate slug/);
});

test('rejects a group whose slug has no page', () => {
  rejects(
    data(),
    /no page at docs\/community\/user-groups\/research\/index\.md/,
    [],
  );
  rejects(data({ groups: [group({ slug: '' })] }), /slug/);
  const { slug, ...unslugged } = group();
  rejects(data({ groups: [unslugged] }), /groups\.\?: .*slug/);
});

test('rejects links that are not https on an allowed host', () => {
  rejects(
    data({ groups: [group({ charter: 'http://github.com/x' })] }),
    /charter must be an https URL/,
  );
  rejects(
    data({
      groups: [
        group({ website: { name: 'Evil', url: 'https://evil.example/' } }),
      ],
    }),
    /website\.url must be an https URL/,
  );
  rejects(
    data({ groups: [group({ website: { name: 'No url' } })] }),
    /website must be null or carry a url/,
  );
  rejects(
    data({
      groups: [group({ website: { name: '', url: 'https://app.lfx.dev/x' } })],
    }),
    /website\.name/,
  );
  rejects(
    data({
      groups: [
        group({
          meetings: [
            { description: 'Weekly', meetingUrl: 'javascript:alert(1)' },
          ],
        }),
      ],
    }),
    /meetings\[0\]: meetingUrl must be an https URL/,
  );
  rejects(
    data({
      groups: [
        group({
          meetings: [
            { description: 'Weekly', notesUrl: 'https://evil.example/' },
          ],
        }),
      ],
    }),
    /notesUrl must be an https URL/,
  );
  rejects(
    data({
      groups: [
        group({
          meetings: [
            { description: 'Weekly', recordingsUrl: 'ftp://youtube.com/' },
          ],
        }),
      ],
    }),
    /recordingsUrl must be an https URL/,
  );
  rejects(
    data({ groups: [group({ meetings: [{ description: '' }] })] }),
    /description/,
  );
  rejects(
    data({ groups: [group({ meetings: {} })] }),
    /meetings must be an array/,
  );
});

test('rejects malformed contact details', () => {
  rejects(
    data({ groups: [group({ contact: null })] }),
    /contact must be an object/,
  );
  rejects(
    data({
      groups: [
        group({
          contact: {
            slackChannel: 'x',
            slackUrl: 'https://evil.example/',
            mailingList: null,
          },
        }),
      ],
    }),
    /contact\.slackUrl must be an https URL/,
  );
  rejects(
    data({
      groups: [
        group({
          contact: {
            slackChannel: null,
            slackUrl: null,
            mailingList: 'https://lists.cncf.io/g/x',
          },
        }),
      ],
    }),
    /contact\.mailingList must be a plain address/,
  );
  rejects(
    data({
      groups: [
        group({
          contact: { slackChannel: '  ', slackUrl: null, mailingList: null },
        }),
      ],
    }),
    /contact\.slackChannel/,
  );
});

test('rejects a group without leads and a lead without an image, name or link', () => {
  rejects(
    data({ groups: [group({ leads: [] })] }),
    /leads must be a non-empty array/,
  );
  rejects(data({ groups: [group({ leads: [lead({ name: '' })] })] }), /name/);
  rejects(
    data({ groups: [group({ leads: [lead({ image: '' })] })] }),
    /missing image/,
  );
  rejects(
    data({
      groups: [
        group({ leads: [lead({ image: 'https://evil.example/a.png' })] }),
      ],
    }),
    /image must be an https URL on an allowed host/,
  );
  rejects(
    data({ groups: [group({ leads: [lead({ github: null, blog: '' })] })] }),
    /no public profile link/,
  );
});
