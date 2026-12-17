import assert from 'node:assert/strict';
import test from 'node:test';

import {
  parseJsonOutput,
  runScriptWithFetchMock,
} from './helpers-fetch-mock.mjs';

const OUTPUT = 'data/user-groups.json';
const GOV_MATCH = 'raw.githubusercontent.com/cncf/tab/main/gov.yaml';
const PEOPLE_MATCH = 'raw.githubusercontent.com/cncf/people/main/people.json';

const PAGE = (slug) => `docs/community/user-groups/${slug}/index.md`;

const GOV_YAML = `
user_groups:
  - name: Research User Group
    dir: research
    charter_link: https://github.com/cncf/tab/blob/main/user-groups/research/CHARTER.md
    website:
      name: Research LFX Page
      url: https://app.lfx.dev/foundation/groups/abc
    leadership:
      - name: Ada Lovelace
        github: ada
        company: Analytical Engines
        role: Chair
      - name: Grace Hopper
        github: grace
        company: Navy
        role: ''
    meetings:
      - description: First Wednesday monthly
        meeting_url: https://zoom.us/j/123
        meeting_notes_url: https://docs.google.com/document/d/abc/edit
        recordings_url: javascript:alert(1)
    contact:
      slack: https://cloud-native.slack.com/archives/C123
      slack_channel: '#ug-research'
      mailing_list: research@lists.cncf.io
  - name: Telecom User Group
    dir: telecom
    leadership:
      - name: Edsger Dijkstra
        github: edsger
`;

function run({
  gov = GOV_YAML,
  pages = ['research', 'telecom'],
  records = [],
  fixtures = {},
  routes = [],
}) {
  return runScriptWithFetchMock({
    script: 'collect-user-groups.mjs',
    fixtures: {
      ...Object.fromEntries(pages.map((slug) => [PAGE(slug), '# page'])),
      ...fixtures,
    },
    // Routes match first-wins, so a test's override goes ahead of the defaults.
    routes: [
      ...routes,
      { match: GOV_MATCH, body: gov },
      { match: PEOPLE_MATCH, body: records },
    ],
    outputs: [OUTPUT],
  });
}

function parseOutput(result) {
  return parseJsonOutput(result, OUTPUT);
}

test('publishes each group with a page, its facts and enriched leads', () => {
  const result = run({
    records: [
      {
        name: 'Ada Lovelace',
        company: 'Somewhere Else',
        bio: 'Computing pioneer',
        location: 'London',
        github: 'https://github.com/ada',
        linkedin: 'https://www.linkedin.com/in/ada-lovelace',
        image: 'ada.jpg',
      },
    ],
  });
  const output = parseOutput(result);
  assert.equal(output.source, 'https://github.com/cncf/tab/blob/main/gov.yaml');
  assert.ok(!Number.isNaN(Date.parse(output.fetchedAt)));
  assert.deepEqual(
    output.groups.map((group) => group.slug),
    ['research', 'telecom'],
  );

  const research = output.groups[0];
  assert.equal(research.name, 'Research User Group');
  assert.equal(
    research.charter,
    'https://github.com/cncf/tab/blob/main/user-groups/research/CHARTER.md',
  );
  assert.deepEqual(research.website, {
    name: 'Research LFX Page',
    url: 'https://app.lfx.dev/foundation/groups/abc',
  });
  assert.deepEqual(research.meetings, [
    {
      description: 'First Wednesday monthly',
      meetingUrl: 'https://zoom.us/j/123',
      notesUrl: 'https://docs.google.com/document/d/abc/edit',
      recordingsUrl: null,
    },
  ]);
  assert.match(result.stderr, /recordings_url is not an https URL/);
  assert.deepEqual(research.contact, {
    slackChannel: 'ug-research',
    slackUrl: 'https://cloud-native.slack.com/archives/C123',
    mailingList: 'research@lists.cncf.io',
  });

  const [ada, grace] = research.leads;
  // gov.yaml name, company and role stay authoritative over cncf/people.
  assert.equal(ada.name, 'Ada Lovelace');
  assert.equal(ada.company, 'Analytical Engines');
  assert.equal(ada.role, 'Chair');
  assert.equal(ada.bio, 'Computing pioneer');
  assert.equal(ada.location, 'London');
  assert.equal(ada.linkedin, 'ada-lovelace');
  assert.equal(
    ada.image,
    'https://raw.githubusercontent.com/cncf/people/main/images/ada.jpg',
  );
  // A lead cncf/people does not know falls back to the GitHub avatar.
  assert.equal(grace.image, 'https://github.com/grace.png');
  assert.equal(grace.github, 'grace');
  assert.equal(grace.bio, '');
  assert.match(result.stdout, /2 user groups with 3 leads \(2 fallbacks\)/);

  const telecom = output.groups[1];
  assert.equal(telecom.charter, null);
  assert.equal(telecom.website, null);
  assert.deepEqual(telecom.meetings, []);
  assert.deepEqual(telecom.contact, {
    slackChannel: null,
    slackUrl: null,
    mailingList: null,
  });
});

test('skips a group without a page, and warns about a page without a group', () => {
  const result = run({ pages: ['research', 'platform-engineering'] });
  const output = parseOutput(result);
  assert.deepEqual(
    output.groups.map((group) => group.slug),
    ['research'],
  );
  assert.match(
    result.stderr,
    /Telecom User Group \(telecom\) but docs\/community\/user-groups\/telecom\/index\.md does not exist/,
  );
  assert.match(
    result.stderr,
    /platform-engineering\/index\.md has no entry in gov\.yaml/,
  );
});

test('skips a group or lead without a name', () => {
  const result = run({
    gov: `
user_groups:
  - dir: research
    leadership:
      - name: Ada Lovelace
        github: ada
      - github: nobody
  - name: Nameless Dir
    leadership: []
  - charter_link: https://github.com/cncf/tab
`,
    pages: ['research'],
  });
  assert.equal(result.status, 1, 'no publishable group must fail closed');
  assert.match(result.stderr, /without a name or dir, skipping: "research"/);
  assert.match(
    result.stderr,
    /without a name or dir, skipping: "Nameless Dir"/,
  );
  assert.match(result.stderr, /without a name or dir, skipping: null/);
  assert.match(result.stderr, /No gov\.yaml user group matches a page/);
});

test('a group without a leadership list is published with no leads', () => {
  const result = run({
    gov: `
user_groups:
  - name: Research User Group
    dir: research
`,
    pages: ['research'],
  });
  assert.deepEqual(parseOutput(result).groups[0].leads, []);
});

test('a lead without a name is dropped and the rest of the group published', () => {
  const result = run({
    gov: `
user_groups:
  - name: Research User Group
    dir: research
    leadership:
      - name: Ada Lovelace
        github: ada
      - github: nobody
      - name: '  '
`,
    pages: ['research'],
  });
  const output = parseOutput(result);
  assert.deepEqual(
    output.groups[0].leads.map((lead) => lead.name),
    ['Ada Lovelace'],
  );
  assert.match(result.stderr, /lead without a name, skipping/);
});

test('leaves the file untouched when nothing changed', () => {
  const first = run({});
  parseOutput(first);
  const second = run({ fixtures: { [OUTPUT]: first.outputs[OUTPUT] } });
  assert.equal(second.status, 0, second.stderr);
  assert.match(second.stdout, /No user group changes detected/);
  assert.equal(second.outputs[OUTPUT], first.outputs[OUTPUT]);
});

test('keeps a previously resolved image when cncf/people and GitHub both lack one', () => {
  const previous = {
    fetchedAt: '2026-01-01T00:00:00.000Z',
    source: 'https://github.com/cncf/tab/blob/main/gov.yaml',
    groups: [
      {
        slug: 'telecom',
        leads: [
          {
            name: 'Edsger Dijkstra',
            github: 'edsger',
            image: 'https://avatars.githubusercontent.com/u/9',
          },
        ],
      },
    ],
  };
  const result = run({
    fixtures: { [OUTPUT]: JSON.stringify(previous) },
    records: [{ name: 'Edsger Dijkstra', github: 'https://github.com/edsger' }],
  });
  const telecom = parseOutput(result).groups.find((g) => g.slug === 'telecom');
  assert.equal(
    telecom.leads[0].image,
    'https://avatars.githubusercontent.com/u/9',
  );
});

test('fails closed when gov.yaml cannot be fetched', () => {
  const result = run({
    routes: [{ match: GOV_MATCH, status: 503 }],
  });
  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /Could not load upstream governance data: cncf\/tab returned 503/,
  );
  assert.equal(result.outputs[OUTPUT], null);
});

test('fails closed when cncf/people cannot be fetched', () => {
  const result = run({
    routes: [{ match: PEOPLE_MATCH, networkError: 'ECONNRESET' }],
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Could not load upstream governance data/);
});

test('fails closed when gov.yaml lists no user groups', () => {
  const result = run({ gov: 'user_groups: []\n' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /lists no user_groups/);
  const missing = run({ gov: 'tab: {}\n' });
  assert.equal(missing.status, 1);
});

test('rejects a GitHub handle that is not a plain account name', () => {
  const result = run({
    gov: `
user_groups:
  - name: Research User Group
    dir: research
    leadership:
      - name: Ada Lovelace
        github: https://github.com/ada
`,
    pages: ['research'],
  });
  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /invalid GitHub handle: "https:\/\/github.com\/ada"/,
  );
  assert.equal(result.outputs[OUTPUT], null);
});

test('a lead without a GitHub handle is published from gov.yaml alone', () => {
  const result = run({
    gov: `
user_groups:
  - name: Research User Group
    dir: research
    leadership:
      - name: Ada Lovelace
        company: Analytical Engines
`,
    pages: ['research'],
  });
  const [ada] = parseOutput(result).groups[0].leads;
  assert.equal(ada.github, null);
  assert.equal(ada.image, '');
  assert.equal(ada.company, 'Analytical Engines');
});
