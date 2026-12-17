// Shared enrichment of curated people entries from cncf/people.
//
// Two collectors publish person profiles: scripts/fetch-community-people.mjs
// (TAB members and CNCF staff, from data/community-roster.json) and
// scripts/collect-user-groups.mjs (user group leads, from cncf/tab's gov.yaml).
// Both carry only a name, handle, company and role per person and fill in the
// bio, photo, location and social links from
// https://raw.githubusercontent.com/cncf/people/main/people.json. The lookup,
// the merge order and the host gates have to agree between them, so they live
// here once.

import { firstAllowedImageUrl, profileImageUrl } from './profile-image.mjs';

// GitHub usernames are alphanumerics plus single internal hyphens, 1-39 chars.
// A handle containing a path separator, dot segment, query or fragment marker
// would re-point requests built from it at a different endpoint and publish
// that response as somebody's profile, so reject it before matching.
export const GITHUB_HANDLE =
  /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;

export const PEOPLE_JSON_URL =
  'https://raw.githubusercontent.com/cncf/people/main/people.json';
const PEOPLE_IMAGE_BASE =
  'https://raw.githubusercontent.com/cncf/people/main/images/';

// Extracts the bare handle from a cncf/people github field, which is a full
// profile URL (e.g. "https://github.com/octocat") rather than a handle.
//
// The handle decides which upstream record is published under which curated
// entry, and every cncf/people record is self-asserted by its own subject, so
// the host has to be decided by parsing rather than by matching text. A
// substring test for "github.com/" is satisfied by any URL that merely
// mentions it — in a path, query or fragment, or on a lookalike host such as
// "https://notgithub.com/<handle>" — which lets one contributor claim another
// contributor's handle and have their own bio, website and social links
// published under that person's name.
export function handleFromUrl(url) {
  if (!url) return null;

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  // Userinfo lets "https://github.com@evil.example/victim" read as GitHub.
  if (parsed.username || parsed.password) return null;

  const host = parsed.hostname.toLowerCase();
  if (host !== 'github.com' && host !== 'www.github.com') return null;

  const segment = parsed.pathname.split('/').filter(Boolean)[0];
  if (!segment) return null;

  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

// cncf/people stores linkedin/twitter as full profile URLs too; pull the last
// non-empty path segment off as the bare handle the site's link builders expect.
export function lastSegment(url) {
  if (!url) return null;
  try {
    const path = new URL(url).pathname.replace(/\/+$/, '');
    const segment = path.split('/').filter(Boolean).pop();
    return segment || null;
  } catch {
    return null;
  }
}

// cncf/people bios are HTML fragments (paragraphs, line breaks, links). Turn
// block-level boundaries into whitespace before stripping tags so sentences
// from separate <p>/<br> elements don't collapse into one run-on string.
export function stripHtml(html) {
  if (!html) return '';
  return html
    .replace(/<\/(p|div|li)>|<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Fetches cncf/people's people.json and indexes it by lowercased GitHub handle.
 *
 * Throws on a failed fetch so each caller decides how to fail; both collectors
 * fail closed, because without the upstream dataset nobody's profile can be
 * refreshed safely and writing degraded data over a good cache is worse than
 * leaving the cache alone.
 *
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<Map<string, object>>}
 */
export async function loadPeopleIndex(fetchImpl = fetch) {
  const response = await fetchImpl(PEOPLE_JSON_URL);
  if (!response.ok) throw new Error(`cncf/people returned ${response.status}`);
  const records = await response.json();
  const index = new Map();
  for (const record of records) {
    const handle = handleFromUrl(record.github);
    if (handle) index.set(handle.toLowerCase(), record);
  }
  return index;
}

function imageUrl(profile) {
  if (!profile?.image) return '';
  // cncf/people entries store either a repo-relative filename or, for some
  // legacy records, a full URL already -- pass an existing URL through. Any
  // scheme counts as "already a URL" so that a non-http value is handed to the
  // host gate below instead of being concatenated onto the mirror base.
  if (/^[a-z][a-z0-9+.-]*:/i.test(profile.image)) return profile.image;
  return PEOPLE_IMAGE_BASE + encodeURIComponent(profile.image);
}

// Picks the first image candidate that survives the host gate, in preference
// order, so a rejected upstream URL degrades to the cached, curated or derived
// avatar instead of being published. Every candidate is checked, not just the
// upstream one: a value cached from a run that predates this gate, or hand-added
// to the curated source, reaches the same <img src> on the page.
export function resolveImage({
  name,
  github,
  profile,
  previous,
  fallbackImages,
  warn = console.warn,
}) {
  const upstream = imageUrl(profile);
  if (upstream && !profileImageUrl(upstream)) {
    warn(
      `cncf/people image for ${name} is not an https URL on an allowed host, ignoring: ${JSON.stringify(upstream)}`,
    );
  }
  return firstAllowedImageUrl(
    upstream,
    previous.image,
    fallbackImages[name],
    github ? `https://github.com/${github}.png` : '',
  );
}

/**
 * Merges one curated entry with its cncf/people record and the previously
 * published profile into the shape the site renders.
 *
 * Curated fields (name, company, role, handles) are authoritative; cncf/people
 * only fills in what the curated source does not provide, and the previously
 * published value is the last resort so a profile that disappears upstream
 * does not blank out on the site.
 *
 * @param {object} options
 * @param {object} options.entry curated person entry
 * @param {object|null} options.profile matching cncf/people record, if any
 * @param {object} [options.previous] previously published profile
 * @param {Record<string, string>} [options.fallbackImages] curated images by name
 * @param {(message: string) => void} [options.warn]
 */
export function enrichPerson({
  entry,
  profile,
  previous = {},
  fallbackImages = {},
  warn,
}) {
  const { name, company, role, github, linkedin, twitter, blog } = entry;
  return {
    name: name || previous.name || '',
    company: company || profile?.company || previous.company || '',
    role: role || previous.role || null,
    bio: stripHtml(profile?.bio) || previous.bio || '',
    location: profile?.location || previous.location || '',
    image: resolveImage({
      name,
      github,
      profile,
      previous,
      fallbackImages,
      warn,
    }),
    github,
    linkedin:
      linkedin || lastSegment(profile?.linkedin) || previous.linkedin || null,
    twitter:
      twitter || lastSegment(profile?.twitter) || previous.twitter || null,
    blog: blog || profile?.website || previous.blog || '',
  };
}
