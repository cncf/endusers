// Render contract for src/components/UserGroup/index.js: the Leads grid and
// the participation facts each docs/community/user-groups/<slug>/ page renders
// from data/user-groups.json.

import assert from 'node:assert/strict';
import test from 'node:test';

import { importWithData } from './helpers-component-data.mjs';
import { importSource } from './helpers-jsx.mjs';
import {
  findAllByType,
  findByType,
  textOf,
  walkElements,
} from './tools/react-element-tree.mjs';

const DATA = '@site/data/user-groups.json';
const userGroups = (await importSource('data/user-groups.json')).default;
const PeopleGrid = (
  await importSource('src/components/shared/PersonProfile.js')
).default;

const EXPAND_LOCAL = { expand: (type) => typeof type === 'function' };

function links(tree) {
  return findAllByType(tree, 'a', EXPAND_LOCAL).map((a) => [
    textOf(a),
    a.props.href,
  ]);
}

function listItems(tree) {
  return findAllByType(tree, 'li', EXPAND_LOCAL).map((li) => textOf(li));
}

const FIXTURE = {
  fetchedAt: '2026-03-04T05:06:07.000Z',
  source: 'https://github.com/cncf/tab/blob/main/gov.yaml',
  groups: [
    {
      slug: 'full',
      name: 'Full User Group',
      charter:
        'https://github.com/cncf/tab/blob/main/user-groups/full/CHARTER.md',
      website: { name: 'Full LFX Page', url: 'https://app.lfx.dev/g/full' },
      meetings: [
        {
          description: 'Weekly on Mondays',
          meetingUrl: 'https://zoom.us/j/1',
          notesUrl: 'https://docs.google.com/document/d/1/edit',
          recordingsUrl: 'https://www.youtube.com/playlist?list=1',
        },
        {
          description: 'Quarterly review',
          meetingUrl: null,
          notesUrl: null,
          recordingsUrl: null,
        },
      ],
      contact: {
        slackChannel: 'ug-full',
        slackUrl: 'https://cloud-native.slack.com/archives/C1',
        mailingList: 'full@lists.cncf.io',
      },
      leads: [
        {
          name: 'Ada Lovelace',
          role: 'Chair',
          company: 'X',
          image: 'https://github.com/ada.png',
          github: 'ada',
        },
      ],
    },
    {
      slug: 'sparse',
      name: 'Sparse User Group',
      charter: null,
      website: null,
      meetings: [],
      contact: { slackChannel: 'ug-sparse', slackUrl: null, mailingList: null },
      leads: [],
    },
  ],
};

// --- live data -------------------------------------------------------------

const live = await importSource('src/components/UserGroup/index.js');

test('every committed group renders a leads grid labelled with its name', () => {
  for (const group of userGroups.groups) {
    const tree = live.UserGroupLeads({ group: group.slug });
    assert.equal(tree.type, PeopleGrid);
    assert.equal(tree.props.people, group.leads);
    assert.equal(tree.props.kicker, group.name);
  }
});

test('every committed group renders its charter and the refresh note', () => {
  for (const group of userGroups.groups) {
    const tree = live.UserGroupFacts({ group: group.slug });
    const hrefs = links(tree).map(([, href]) => href);
    assert.ok(hrefs.includes(group.charter), `${group.slug} links its charter`);
    assert.ok(hrefs.includes(userGroups.source));
  }
});

test('every user group page names a slug the data carries', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const dir = new URL('../docs/community/user-groups/', import.meta.url);
  const slugs = new Set(userGroups.groups.map((group) => group.slug));
  for (const entry of readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)) {
    const source = readFileSync(new URL(`${entry}/index.md`, dir), 'utf8');
    const used = [
      ...source.matchAll(/<UserGroup(?:Leads|Facts) group="([^"]+)"/g),
    ].map(([, slug]) => slug);
    assert.deepEqual(
      used,
      [entry, entry],
      `${entry} renders both components for itself`,
    );
    assert.ok(slugs.has(entry), `${entry} has data`);
  }
});

// --- fixture data ------------------------------------------------------------

// The fixture swaps the module-scope data binding for the whole process, so
// each test installs it and restores the committed data before it returns.
async function withFixture(data, run) {
  const { UserGroupLeads, UserGroupFacts, findGroup, cleanup } =
    await importWithData('src/components/UserGroup/index.js', { [DATA]: data });
  try {
    run({ UserGroupLeads, UserGroupFacts, findGroup });
  } finally {
    cleanup();
  }
}

test('findGroup resolves a slug and is undefined for an unknown one', () =>
  withFixture(FIXTURE, ({ findGroup }) => {
    assert.equal(findGroup('full').name, 'Full User Group');
    assert.equal(findGroup('missing'), undefined);
  }));

test('UserGroupLeads renders nothing for an unknown group or one without leads', () =>
  withFixture(FIXTURE, ({ UserGroupLeads }) => {
    assert.equal(UserGroupLeads({ group: 'missing' }), null);
    assert.equal(UserGroupLeads({ group: 'sparse' }), null);
    const tree = UserGroupLeads({ group: 'full' });
    assert.equal(tree.props.kicker, 'Full User Group');
    assert.equal(tree.props.people.length, 1);
  }));

test('UserGroupFacts renders nothing for an unknown group', () =>
  withFixture(FIXTURE, ({ UserGroupFacts }) => {
    assert.equal(UserGroupFacts({ group: 'missing' }), null);
  }));

test('UserGroupFacts lists every fact with its links opening in a new tab', () =>
  withFixture(FIXTURE, ({ UserGroupFacts }) => {
    const tree = UserGroupFacts({ group: 'full' });
    assert.equal(tree.props.className, 'facts');
    assert.deepEqual(links(tree), [
      [
        'group charter',
        'https://github.com/cncf/tab/blob/main/user-groups/full/CHARTER.md',
      ],
      ['Full LFX Page', 'https://app.lfx.dev/g/full'],
      ['Join', 'https://zoom.us/j/1'],
      ['Notes', 'https://docs.google.com/document/d/1/edit'],
      ['Recordings', 'https://www.youtube.com/playlist?list=1'],
      ['#ug-full', 'https://cloud-native.slack.com/archives/C1'],
      ['full@lists.cncf.io', 'mailto:full@lists.cncf.io'],
      [
        'End User TAB governance file',
        'https://github.com/cncf/tab/blob/main/gov.yaml',
      ],
    ]);
    for (const a of findAllByType(tree, 'a', EXPAND_LOCAL)) {
      assert.equal(a.props.rel, 'noreferrer');
      assert.equal(
        a.props.target,
        a.props.href.startsWith('mailto:') ? undefined : '_blank',
      );
    }
    const items = listItems(tree);
    assert.match(items[0], /^Read the group charter\.$/);
    assert.match(items[1], /^Visit the Full LFX Page\.$/);
    assert.match(items[2], /^Join a meeting:/);
    assert.match(items[3], /^Weekly on MondaysJoinNotesRecordings$/);
    assert.equal(items[4], 'Quarterly review');
    assert.match(items[5], /^Chat in #ug-full on the CNCF Slack\.$/);
    assert.match(
      items[6],
      /^Subscribe to the full@lists\.cncf\.io mailing list\.$/,
    );
    assert.equal(
      textOf(findByType(tree, 'p')),
      'Leads and participation details come from the End User TAB governance file, last refreshed March 4, 2026.',
    );
    const spans = findAllByType(tree, 'span', EXPAND_LOCAL);
    assert.equal(
      spans.length,
      1,
      'only the meeting with links gets a link group',
    );
    assert.equal(spans[0].props.className, 'meetingLinks');
  }));

test('UserGroupFacts omits absent facts and links a channel without an archive URL to the Slack invite', () =>
  withFixture(FIXTURE, ({ UserGroupFacts }) => {
    const tree = UserGroupFacts({ group: 'sparse' });
    assert.deepEqual(listItems(tree), [
      'Chat in #ug-sparse on the CNCF Slack.',
    ]);
    assert.deepEqual(links(tree)[0], ['#ug-sparse', 'https://slack.cncf.io/']);
  }));

test('the refresh note is omitted when fetchedAt does not parse', () =>
  withFixture({ ...FIXTURE, fetchedAt: 'nonsense' }, ({ UserGroupFacts }) => {
    const tree = UserGroupFacts({ group: 'sparse' });
    assert.equal(findByType(tree, 'p'), undefined);
    assert.equal(
      [...walkElements(tree)].some(
        (el) => el.props?.className === 'sourceNote',
      ),
      false,
    );
  }));
