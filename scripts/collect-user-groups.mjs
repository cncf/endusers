#!/usr/bin/env node
// Collects data/user-groups.json from cncf/tab's gov.yaml: each user group's
// charter, LFX page, meetings and contact channels, plus its leads enriched
// from cncf/people the same way the TAB roster is. The group pages under
// docs/community/user-groups/ render it through <UserGroupLeads /> and
// <UserGroupFacts />. Never edit the output by hand; refresh it with
// `npm run collect:user-groups` and gate it with `npm run validate:user-groups`.
import {
  existsSync,
  readFileSync,
  readdirSync,
  mkdirSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import {
  GITHUB_HANDLE,
  enrichPerson,
  loadPeopleIndex,
} from './lib/people-enrichment.mjs';
import {
  GOV_YAML_SOURCE,
  GOV_YAML_URL,
  normalizeGroupFacts,
} from './lib/user-groups.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = join(root, 'data/user-groups.json');
const pagesDir = join(root, 'docs/community/user-groups');

// Only groups with a page on this site are published: gov.yaml's `dir` is the
// page slug. A group that is new upstream is logged so somebody adds its page,
// but it cannot break the build or publish a lead nobody can reach.
const pageSlugs = new Set(
  readdirSync(pagesDir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        existsSync(join(pagesDir, entry.name, 'index.md')),
    )
    .map((entry) => entry.name),
);

const existing = existsSync(output)
  ? JSON.parse(readFileSync(output, 'utf8'))
  : {};
const existingGroups = Array.isArray(existing.groups) ? existing.groups : [];

let gov;
let peopleIndex;
try {
  const response = await fetch(GOV_YAML_URL);
  if (!response.ok) throw new Error(`cncf/tab returned ${response.status}`);
  gov = parseYaml(await response.text());
  peopleIndex = await loadPeopleIndex();
} catch (error) {
  // Without either upstream dataset nothing can be refreshed safely. Fail
  // closed rather than writing degraded data over a good cache.
  console.error(`Could not load upstream governance data: ${error.message}`);
  process.exit(1);
}

const upstreamGroups = Array.isArray(gov?.user_groups) ? gov.user_groups : [];
if (upstreamGroups.length === 0) {
  console.error(
    'gov.yaml lists no user_groups; refusing to publish an empty file',
  );
  process.exit(1);
}

const groups = [];
let fallbacks = 0;

for (const upstream of upstreamGroups) {
  const facts = normalizeGroupFacts(upstream);
  if (!facts.slug || !facts.name) {
    console.warn(
      `gov.yaml user group without a name or dir, skipping: ${JSON.stringify(upstream.name ?? upstream.dir ?? null)}`,
    );
    continue;
  }
  if (!pageSlugs.has(facts.slug)) {
    console.warn(
      `gov.yaml lists ${facts.name} (${facts.slug}) but docs/community/user-groups/${facts.slug}/index.md does not exist; add the page to publish it`,
    );
    continue;
  }

  const previousLeads =
    existingGroups.find((group) => group.slug === facts.slug)?.leads ?? [];
  const leads = [];
  for (const person of Array.isArray(upstream.leadership)
    ? upstream.leadership
    : []) {
    const name = typeof person?.name === 'string' ? person.name.trim() : '';
    if (!name) {
      console.warn(`${facts.name}: lead without a name, skipping`);
      continue;
    }
    const github =
      typeof person.github === 'string' && person.github.trim()
        ? person.github.trim()
        : null;
    if (github && !GITHUB_HANDLE.test(github)) {
      console.error(
        `gov.yaml: ${name} has an invalid GitHub handle: ${JSON.stringify(github)}`,
      );
      process.exit(1);
    }

    const previous =
      previousLeads.find((lead) => github && lead.github === github) ?? {};
    const profile = (github && peopleIndex.get(github.toLowerCase())) || null;
    if (github && !profile) fallbacks += 1;

    leads.push(
      enrichPerson({
        entry: {
          name,
          company:
            typeof person.company === 'string' ? person.company.trim() : '',
          role: typeof person.role === 'string' ? person.role.trim() : '',
          github,
        },
        profile,
        previous,
      }),
    );
  }

  groups.push({ ...facts, leads });
}

for (const slug of pageSlugs) {
  if (!groups.some((group) => group.slug === slug)) {
    console.warn(
      `docs/community/user-groups/${slug}/index.md has no entry in gov.yaml; its leads and facts will render empty`,
    );
  }
}

if (groups.length === 0) {
  console.error(
    'No gov.yaml user group matches a page under docs/community/user-groups; refusing to publish an empty file',
  );
  process.exit(1);
}

groups.sort((a, b) => a.slug.localeCompare(b.slug));

// Only bump fetchedAt and rewrite the file when the content changed, so a
// weekly run with nothing new does not open a no-op refresh PR (ADR 0009).
if (
  existsSync(output) &&
  JSON.stringify(groups) === JSON.stringify(existingGroups)
) {
  console.log('No user group changes detected; leaving file untouched.');
  process.exit(0);
}

mkdirSync(join(root, 'data'), { recursive: true });
writeFileSync(
  output,
  JSON.stringify(
    { fetchedAt: new Date().toISOString(), source: GOV_YAML_SOURCE, groups },
    null,
    2,
  ) + '\n',
);
console.log(
  `Refreshed ${groups.length} user groups with ${groups.reduce((n, g) => n + g.leads.length, 0)} leads${fallbacks ? ` (${fallbacks} fallback${fallbacks === 1 ? '' : 's'})` : ''}`,
);
