#!/usr/bin/env node
// Validates data/user-groups.json — the generated file behind the Leads grid
// and facts block on each docs/community/user-groups/<slug>/ page. Never edit
// it by hand; refresh it with `npm run collect:user-groups`.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkIsoTimestamp,
  checkNonEmptyString,
  collectError,
  reportAndExit,
} from './lib/validate-utils.mjs';
import { profileImageUrl } from './lib/profile-image.mjs';
import {
  GOV_YAML_SOURCE,
  mailingListAddress,
  userGroupUrl,
} from './lib/user-groups.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const FILE = 'user-groups.json';
const data = JSON.parse(readFileSync(join(root, 'data', FILE), 'utf8'));
const errors = [];

// No age check, as for community-people.json: the collector rewrites the file
// only when its content changes (ADR 0009), so fetchedAt is expected to sit
// still while the weekly refresh stays green.
checkIsoTimestamp(errors, FILE, 'fetchedAt', data.fetchedAt, {
  message: 'fetchedAt must be strict ISO 8601',
  futureToleranceMs: 60_000,
});

if (data.source !== GOV_YAML_SOURCE) {
  collectError(
    errors,
    FILE,
    'error',
    `source must be ${GOV_YAML_SOURCE}, got ${JSON.stringify(data.source)}`,
  );
}

const groups = Array.isArray(data.groups) ? data.groups : null;
if (!groups || groups.length === 0) {
  collectError(errors, FILE, 'error', 'groups must be a non-empty array');
}

// Every rendered link is checked again here, not only in the collector: the
// file is committed and could be hand-edited or cached from a run that
// predates a gate, and these hrefs reach every visitor.
function checkLink(path, field, value) {
  if (value === null || value === undefined) return;
  if (userGroupUrl(value) !== value) {
    collectError(
      errors,
      path,
      'error',
      `${field} must be an https URL on an allowed host: ${JSON.stringify(value)}`,
    );
  }
}

const seen = new Set();
for (const group of groups ?? []) {
  const path = `groups.${group?.slug ?? '?'}`;
  checkNonEmptyString(errors, path, 'slug', group.slug);
  checkNonEmptyString(errors, path, 'name', group.name);

  if (seen.has(group.slug)) {
    collectError(errors, path, 'error', 'duplicate slug');
  }
  seen.add(group.slug);

  // The slug is the page the facts render on; a group without a page would
  // publish nothing a visitor can reach and signals a renamed gov.yaml dir.
  if (
    typeof group.slug === 'string' &&
    !existsSync(
      join(root, 'docs/community/user-groups', group.slug, 'index.md'),
    )
  ) {
    collectError(
      errors,
      path,
      'error',
      `no page at docs/community/user-groups/${group.slug}/index.md`,
    );
  }

  checkLink(path, 'charter', group.charter);
  if (group.website !== null) {
    checkNonEmptyString(errors, path, 'website.name', group.website?.name);
    checkLink(path, 'website.url', group.website?.url);
    if (!group.website?.url) {
      collectError(
        errors,
        path,
        'error',
        'website must be null or carry a url',
      );
    }
  }

  if (!Array.isArray(group.meetings)) {
    collectError(errors, path, 'error', 'meetings must be an array');
  } else {
    group.meetings.forEach((meeting, index) => {
      const meetingPath = `${path}.meetings[${index}]`;
      checkNonEmptyString(
        errors,
        meetingPath,
        'description',
        meeting?.description,
      );
      checkLink(meetingPath, 'meetingUrl', meeting?.meetingUrl);
      checkLink(meetingPath, 'notesUrl', meeting?.notesUrl);
      checkLink(meetingPath, 'recordingsUrl', meeting?.recordingsUrl);
    });
  }

  const contact = group.contact;
  if (!contact || typeof contact !== 'object') {
    collectError(errors, path, 'error', 'contact must be an object');
  } else {
    checkLink(path, 'contact.slackUrl', contact.slackUrl);
    if (
      contact.mailingList !== null &&
      mailingListAddress(contact.mailingList) !== contact.mailingList
    ) {
      collectError(
        errors,
        path,
        'error',
        `contact.mailingList must be a plain address: ${JSON.stringify(contact.mailingList)}`,
      );
    }
    if (contact.slackChannel !== null) {
      checkNonEmptyString(
        errors,
        path,
        'contact.slackChannel',
        contact.slackChannel,
      );
    }
  }

  if (!Array.isArray(group.leads) || group.leads.length === 0) {
    collectError(errors, path, 'error', 'leads must be a non-empty array');
    continue;
  }
  for (const lead of group.leads) {
    const leadPath = `${path}.leads.${lead?.name || '?'}`;
    checkNonEmptyString(errors, leadPath, 'name', lead?.name);
    if (!lead?.image) {
      collectError(errors, leadPath, 'error', 'missing image');
    } else if (!profileImageUrl(lead.image)) {
      // Rendered as an <img src> for every visitor.
      collectError(
        errors,
        leadPath,
        'error',
        `image must be an https URL on an allowed host: ${JSON.stringify(lead.image)}`,
      );
    }
    if (!lead?.github && !lead?.linkedin && !lead?.twitter && !lead?.blog) {
      collectError(errors, leadPath, 'error', 'no public profile link');
    }
  }
}

reportAndExit(errors, 'user groups');
console.log(
  `Validated ${groups.length} user groups with ${groups.reduce((n, g) => n + g.leads.length, 0)} leads`,
);
