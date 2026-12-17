#!/usr/bin/env node
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  GITHUB_HANDLE,
  enrichPerson,
  loadPeopleIndex,
} from './lib/people-enrichment.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = join(root, 'data/community-people.json');
const rosterPath = join(root, 'data/community-roster.json');

const roster = JSON.parse(readFileSync(rosterPath, 'utf8'));
const people = roster.sections;
const fallbackImages = roster.fallbackImages;

const existing = existsSync(output)
  ? JSON.parse(readFileSync(output, 'utf8'))
  : {};
const existingPeople = existing.people ?? {};

let peopleIndex = null;
try {
  peopleIndex = await loadPeopleIndex();
} catch (error) {
  // Without the upstream dataset we cannot safely refresh anyone's profile.
  // Fail closed rather than writing degraded data over a good cache.
  console.error(`Could not load cncf/people/people.json: ${error.message}`);
  process.exit(1);
}

const result = {};
let fallbacks = 0;

for (const [section, entries] of Object.entries(people)) {
  result[section] = [];
  for (const entry of entries) {
    const { name, github } = entry;
    if (github && !GITHUB_HANDLE.test(github)) {
      console.error(
        `data/community-roster.json: ${name} has an invalid GitHub handle: ${JSON.stringify(github)}`,
      );
      process.exit(1);
    }

    const previous =
      existingPeople[section]?.find(
        (person) => person.github === github && github,
      ) ?? {};
    const profile = (github && peopleIndex.get(github.toLowerCase())) || null;
    if (github && !profile) fallbacks += 1;

    // Roster fields (name, company, role) are curated and authoritative;
    // cncf/people only fills in what the roster does not already provide.
    result[section].push(
      enrichPerson({ entry, profile, previous, fallbackImages }),
    );
  }
}

// Only bump fetchedAt and rewrite the file when the profiles themselves
// changed. cncf/people is checked on a schedule but rarely changes day to
// day, so touching fetchedAt on every run would open a no-op refresh PR each
// time (matches the same fix in scripts/collect-radar-reports.mjs, #648).
if (
  existsSync(output) &&
  JSON.stringify(result) === JSON.stringify(existingPeople)
) {
  console.log('No community profile changes detected; leaving file untouched.');
  process.exit(0);
}

mkdirSync(join(root, 'data'), { recursive: true });
writeFileSync(
  output,
  JSON.stringify(
    { fetchedAt: new Date().toISOString(), people: result },
    null,
    2,
  ) + '\n',
);
console.log(
  `Refreshed ${Object.values(result).flat().length} community profiles${fallbacks ? ` (${fallbacks} fallback${fallbacks === 1 ? '' : 's'})` : ''}`,
);
