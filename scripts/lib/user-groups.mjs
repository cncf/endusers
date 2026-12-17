// Shape and link policy for data/user-groups.json, shared by
// scripts/collect-user-groups.mjs (which writes it from cncf/tab's gov.yaml)
// and scripts/validate-user-groups.mjs (which gates what it wrote).
//
// gov.yaml is maintained in a repository this project does not control and is
// refreshed unattended, so every URL it carries is treated as untrusted input:
// it has to be https, carry no userinfo, and sit on a host the group pages
// already link to. A value that fails is dropped with a warning rather than
// failing the run, because a single mistyped meeting link in gov.yaml should
// not stop every other group's leads from refreshing.

import { isSafeUrl } from './url-safety.mjs';

export const GOV_YAML_URL =
  'https://raw.githubusercontent.com/cncf/tab/main/gov.yaml';
export const GOV_YAML_SOURCE = 'https://github.com/cncf/tab/blob/main/gov.yaml';

/**
 * Hosts a user group fact may link to, together with their subdomains. The
 * list is the set of services the hand-written group pages already pointed
 * at before these facts were generated; extend it deliberately when gov.yaml
 * starts naming another.
 */
export const USER_GROUP_LINK_HOSTS = [
  'cncf.io',
  'github.com',
  'lfx.dev',
  'linuxfoundation.org',
  'zoom.us',
  'docs.google.com',
  'slack.com',
  'youtube.com',
  'lists.cncf.io',
];

/**
 * The URL when `value` is an https link on an allowed host, else null.
 *
 * @param {unknown} value
 * @returns {string|null}
 */
export function userGroupUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const url = isSafeUrl(value.trim(), {
    allowedHostSuffixes: USER_GROUP_LINK_HOSTS,
  });
  return url ? url.href : null;
}

// Mailing lists are rendered as mailto: links, so the value has to be a bare
// address rather than anything the browser would interpret as a URL.
const MAILING_LIST = /^[^\s@/?#]+@[^\s@/?#]+\.[^\s@/?#]+$/;

/**
 * The address when `value` is a plain mailing-list address, else null.
 *
 * @param {unknown} value
 * @returns {string|null}
 */
export function mailingListAddress(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return MAILING_LIST.test(trimmed) ? trimmed : null;
}

function text(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function gatedUrl(value, label, warn) {
  const url = userGroupUrl(value);
  if (!url && text(value)) {
    warn(
      `${label} is not an https URL on an allowed host, dropping: ${JSON.stringify(value)}`,
    );
  }
  return url;
}

/**
 * Normalises a gov.yaml group's facts (everything but its people) into the
 * published shape.
 *
 * @param {object} group one entry of gov.yaml's `user_groups`
 * @param {(message: string) => void} [warn]
 */
export function normalizeGroupFacts(group, warn = console.warn) {
  const slug = text(group.dir);
  const name = text(group.name);
  const label = `${name ?? slug ?? 'user group'}:`;

  const websiteUrl = gatedUrl(group.website?.url, `${label} website`, warn);
  const website = websiteUrl
    ? { name: text(group.website?.name) ?? 'Website', url: websiteUrl }
    : null;

  const meetings = [];
  for (const meeting of Array.isArray(group.meetings) ? group.meetings : []) {
    const description = text(meeting?.description);
    if (!description) {
      warn(`${label} meeting without a description, dropping`);
      continue;
    }
    meetings.push({
      description,
      meetingUrl: gatedUrl(meeting.meeting_url, `${label} meeting_url`, warn),
      notesUrl: gatedUrl(
        meeting.meeting_notes_url,
        `${label} meeting_notes_url`,
        warn,
      ),
      recordingsUrl: gatedUrl(
        meeting.recordings_url,
        `${label} recordings_url`,
        warn,
      ),
    });
  }

  const contactSource = group.contact ?? {};
  const mailingList = mailingListAddress(contactSource.mailing_list);
  if (!mailingList && text(contactSource.mailing_list)) {
    warn(
      `${label} mailing_list is not a plain address, dropping: ${JSON.stringify(contactSource.mailing_list)}`,
    );
  }
  const contact = {
    slackChannel: text(contactSource.slack_channel)?.replace(/^#/, '') ?? null,
    slackUrl: gatedUrl(contactSource.slack, `${label} contact.slack`, warn),
    mailingList,
  };

  return {
    slug,
    name,
    charter: gatedUrl(group.charter_link, `${label} charter_link`, warn),
    website,
    meetings,
    contact,
  };
}
