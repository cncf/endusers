import assert from 'node:assert/strict';
import test from 'node:test';

import {
  GOV_YAML_SOURCE,
  GOV_YAML_URL,
  USER_GROUP_LINK_HOSTS,
  mailingListAddress,
  normalizeGroupFacts,
  userGroupUrl,
} from '../scripts/lib/user-groups.mjs';

test('the fetch URL and the published source point at the same file', () => {
  assert.equal(
    GOV_YAML_URL,
    'https://raw.githubusercontent.com/cncf/tab/main/gov.yaml',
  );
  assert.equal(
    GOV_YAML_SOURCE,
    'https://github.com/cncf/tab/blob/main/gov.yaml',
  );
});

test('userGroupUrl accepts https on an allowed host or its subdomain only', () => {
  for (const host of USER_GROUP_LINK_HOSTS) {
    assert.equal(userGroupUrl(`https://${host}/x`), `https://${host}/x`);
    assert.equal(
      userGroupUrl(`https://sub.${host}/x`),
      `https://sub.${host}/x`,
    );
  }
  assert.equal(userGroupUrl(' https://zoom.us/j/1 '), 'https://zoom.us/j/1');
  assert.equal(userGroupUrl('http://github.com/x'), null);
  assert.equal(userGroupUrl('https://evil.example/'), null);
  assert.equal(userGroupUrl('https://github.com@evil.example/'), null);
  assert.equal(userGroupUrl('https://notgithub.com/'), null);
  assert.equal(userGroupUrl('javascript:alert(1)'), null);
  assert.equal(userGroupUrl(''), null);
  assert.equal(userGroupUrl('   '), null);
  assert.equal(userGroupUrl(42), null);
  assert.equal(userGroupUrl(undefined), null);
});

test('mailingListAddress accepts a bare address and nothing URL-like', () => {
  assert.equal(mailingListAddress(' a@lists.cncf.io '), 'a@lists.cncf.io');
  assert.equal(mailingListAddress('https://lists.cncf.io/g/x'), null);
  assert.equal(mailingListAddress('a@b'), null);
  assert.equal(mailingListAddress('a b@lists.cncf.io'), null);
  assert.equal(mailingListAddress('a@lists.cncf.io?subject=x'), null);
  assert.equal(mailingListAddress(null), null);
});

test('normalizeGroupFacts maps every gov.yaml field and strips the Slack hash', () => {
  const warnings = [];
  const facts = normalizeGroupFacts(
    {
      name: ' Research User Group ',
      dir: 'research',
      charter_link: 'https://github.com/cncf/tab/blob/main/x.md',
      website: { name: 'LFX', url: 'https://app.lfx.dev/g/1' },
      meetings: [
        {
          description: 'Monthly',
          meeting_url: 'https://zoom.us/j/1',
          meeting_notes_url: 'https://docs.google.com/document/d/1/edit',
          recordings_url: 'https://www.youtube.com/playlist?list=1',
        },
      ],
      contact: {
        slack: 'https://cloud-native.slack.com/archives/C1',
        slack_channel: '#ug-research',
        mailing_list: 'research@lists.cncf.io',
      },
    },
    (message) => warnings.push(message),
  );
  assert.deepEqual(facts, {
    slug: 'research',
    name: 'Research User Group',
    charter: 'https://github.com/cncf/tab/blob/main/x.md',
    website: { name: 'LFX', url: 'https://app.lfx.dev/g/1' },
    meetings: [
      {
        description: 'Monthly',
        meetingUrl: 'https://zoom.us/j/1',
        notesUrl: 'https://docs.google.com/document/d/1/edit',
        recordingsUrl: 'https://www.youtube.com/playlist?list=1',
      },
    ],
    contact: {
      slackChannel: 'ug-research',
      slackUrl: 'https://cloud-native.slack.com/archives/C1',
      mailingList: 'research@lists.cncf.io',
    },
  });
  assert.deepEqual(warnings, []);
});

test('normalizeGroupFacts nulls what is absent and drops what fails the gates, with a warning each', () => {
  const warnings = [];
  const facts = normalizeGroupFacts(
    {
      name: 'Telecom User Group',
      dir: 'telecom',
      charter_link: 'http://github.com/insecure',
      website: { url: 'https://app.lfx.dev/g/2' },
      meetings: [
        { description: '', meeting_url: 'https://zoom.us/j/2' },
        { description: 'Weekly', meeting_url: 'https://evil.example/' },
        null,
      ],
      contact: { mailing_list: 'https://lists.cncf.io/g/telecom' },
    },
    (message) => warnings.push(message),
  );
  assert.equal(facts.charter, null);
  assert.deepEqual(facts.website, {
    name: 'Website',
    url: 'https://app.lfx.dev/g/2',
  });
  assert.deepEqual(facts.meetings, [
    {
      description: 'Weekly',
      meetingUrl: null,
      notesUrl: null,
      recordingsUrl: null,
    },
  ]);
  assert.deepEqual(facts.contact, {
    slackChannel: null,
    slackUrl: null,
    mailingList: null,
  });
  assert.deepEqual(warnings, [
    'Telecom User Group: meeting without a description, dropping',
    'Telecom User Group: meeting_url is not an https URL on an allowed host, dropping: "https://evil.example/"',
    'Telecom User Group: meeting without a description, dropping',
    'Telecom User Group: mailing_list is not a plain address, dropping: "https://lists.cncf.io/g/telecom"',
    'Telecom User Group: charter_link is not an https URL on an allowed host, dropping: "http://github.com/insecure"',
  ]);
});

test('normalizeGroupFacts tolerates a bare entry and labels it by dir or generically', () => {
  const warnings = [];
  const bare = normalizeGroupFacts({}, (m) => warnings.push(m));
  assert.deepEqual(bare, {
    slug: null,
    name: null,
    charter: null,
    website: null,
    meetings: [],
    contact: { slackChannel: null, slackUrl: null, mailingList: null },
  });
  assert.deepEqual(warnings, []);

  normalizeGroupFacts(
    {
      dir: 'orphan',
      website: { name: 'Bad', url: 'ftp://lfx.dev/' },
      meetings: 'none',
    },
    (m) => warnings.push(m),
  );
  assert.deepEqual(warnings, [
    'orphan: website is not an https URL on an allowed host, dropping: "ftp://lfx.dev/"',
  ]);

  normalizeGroupFacts({ charter_link: 'nope' }, (m) => warnings.push(m));
  assert.equal(
    warnings.at(-1),
    'user group: charter_link is not an https URL on an allowed host, dropping: "nope"',
  );
});

test('normalizeGroupFacts names each gated link in its warning and leaves an inner hash alone', () => {
  const warnings = [];
  const facts = normalizeGroupFacts(
    {
      name: 'G',
      dir: 'g',
      meetings: [
        {
          description: 'Weekly',
          meeting_notes_url: 'https://evil.example/notes',
          recordings_url: 'https://evil.example/recordings',
        },
      ],
      contact: { slack: 'https://evil.example/slack', slack_channel: 'a#b' },
    },
    (m) => warnings.push(m),
  );
  assert.equal(facts.contact.slackChannel, 'a#b');
  assert.deepEqual(warnings, [
    'G: meeting_notes_url is not an https URL on an allowed host, dropping: "https://evil.example/notes"',
    'G: recordings_url is not an https URL on an allowed host, dropping: "https://evil.example/recordings"',
    'G: contact.slack is not an https URL on an allowed host, dropping: "https://evil.example/slack"',
  ]);
});

test('normalizeGroupFacts does not warn about an empty value', () => {
  const warnings = [];
  normalizeGroupFacts(
    {
      name: 'G',
      dir: 'g',
      charter_link: '  ',
      contact: { slack: '', mailing_list: ' ' },
    },
    (m) => warnings.push(m),
  );
  assert.deepEqual(warnings, []);
});
