import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { runImportArchitectureIssue } from './helpers-import-issue-sandbox.mjs';

// Every label the issue template renders, in template order. Mirrors
// scripts/import-architecture-issue.mjs's BODY_SECTIONS/field lookups: the
// script depends on these exact strings appearing as `### <label>` headings.
const LABELS = [
  'Organization or Team Name',
  'Organization Website',
  'Contact',
  'Contact Email',
  'Organization Size',
  'Target User Base Size',
  'Industries',
  'Tags',
  'Relevant CNCF Projects',
  'Describe your organisation',
  'Describe your entity and/or team',
  'Brief overview of your architecture and any potential goals you are trying to achieve with it?',
  'Can you expand on why you are using those projects/services?',
  'What has worked well?',
  'What has not worked well?',
  'What sort of "glue" have you had to develop to enable usage of your architecture?',
  'Has your architecture evolved? What lessons did you learn from previous iterations?',
  "What's next for your architecture? What are you looking to do next?",
];

// Builds a realistic GitHub issue-form body: `### <label>\n\n<value>\n\n` per
// field, with `_No response_` for any field the caller did not answer.
function issueBody(answers) {
  return (
    LABELS.map(
      (label) => `### ${label}\n\n${answers[label] ?? '_No response_'}\n`,
    ).join('\n') + '\n'
  );
}

const REQUIRED_ANSWERS = {
  'Organization or Team Name': 'Acme Corp',
  'Organization Website': 'https://acme.example',
  Contact: 'Jane Doe',
  Industries: 'Retail, Logistics',
  'Relevant CNCF Projects': 'Kubernetes | | 2019 | 1.30 | Core platform.',
  'Describe your organisation': 'Acme Corp builds widgets.',
  'Brief overview of your architecture and any potential goals you are trying to achieve with it?':
    'We run a multi-region platform on Kubernetes.',
};

// The three copies of these strings, and what keeps them in step.
//
// GitHub renders each issue-form field as a `### <label>` heading followed by
// the response, so the `label:` text in
// .github/ISSUE_TEMPLATE/reference-architecture.yml is the only link between
// the form and scripts/import-architecture-issue.mjs, which says so in its own
// header. The script holds the second copy, in BODY_SECTIONS and its
// `field(fields, 'Organization or Team Name')` lookup; LABELS above is the
// third.
//
// The script-to-LABELS half is already enforced, behaviourally: every test in
// this file drives the real script over a body built from LABELS, so a
// BODY_SECTIONS label that stopped matching fails them. The template half was
// not enforced by anything. A maintainer retitling a form field -- a copy edit
// that touches no code, passes review on its own merits, and is exactly the
// kind of change a YAML form invites -- would leave this suite green and break
// the importer only when a real submitter's issue was labelled, surfacing as
// an automated failure comment on that submitter's issue.
//
// These two guards close that half, which closes the triangle.
const TEMPLATE_FIELDS = parse(
  readFileSync(
    fileURLToPath(
      new URL(
        '../.github/ISSUE_TEMPLATE/reference-architecture.yml',
        import.meta.url,
      ),
    ),
    'utf8',
  ),
).body.filter((element) => element.type !== 'markdown');

test('LABELS mirrors the issue form, field for field and in order', () => {
  assert.deepEqual(
    TEMPLATE_FIELDS.map((element) => element.attributes.label),
    LABELS,
    'the reference-architecture issue form and the headings this suite feeds ' +
      'the importer have drifted; the form\u2019s `label:` text is what GitHub ' +
      'renders as `### <label>`, so a label only the form knows about is a ' +
      'section the importer will never find',
  );
});

test('every field the issue form requires is answered by the fixture', () => {
  // Subset rather than equality: a field the form leaves optional may still be
  // one the script refuses to proceed without, and REQUIRED_ANSWERS is free to
  // answer it. The direction that must hold is the other one -- a fixture
  // calling itself the required answers cannot omit something the form makes
  // mandatory, or the suite is proving the importer works on a body no real
  // submitter can send.
  const required = TEMPLATE_FIELDS.filter(
    (element) => element.validations?.required,
  ).map((element) => element.attributes.label);
  const answered = Object.keys(REQUIRED_ANSWERS);
  assert.deepEqual(
    required.filter((label) => !answered.includes(label)),
    [],
    'REQUIRED_ANSWERS omits a field the issue form marks required',
  );
});

function fixtureIssue(overrides = {}, answers = {}) {
  return {
    number: 900,
    title: '[Reference Architecture]: Acme - Cloud Native Platform',
    html_url: 'https://github.com/cncf/endusers/issues/900',
    created_at: '2026-10-20T23:30:00Z',
    updated_at: '2026-10-22T08:15:00Z',
    body: issueBody({ ...REQUIRED_ANSWERS, ...answers }),
    ...overrides,
  };
}

test('imports a labeled issue into a docs page whose front matter generates the catalog', () => {
  const run = runImportArchitectureIssue({ issue: fixtureIssue() });
  try {
    assert.equal(run.status, 0, run.stderr);
    assert.match(
      run.stdout,
      /Imported reference architecture "acme-corp" from issue #900/,
    );

    const catalog = run.readJson('data/architectures/catalog.json');
    assert.equal(catalog.length, 1);
    assert.deepEqual(catalog[0], {
      id: 'acme-corp',
      title: 'Acme - Cloud Native Platform',
      organization: 'Acme Corp',
      summary: 'Acme Corp builds widgets.',
      industries: ['Retail', 'Logistics'],
      tags: [],
      projects: ['Kubernetes'],
      sourceUrl: 'https://github.com/cncf/endusers/issues/900',
      sourceIssue: 900,
      published: '2026-10-20',
      updated: '2026-10-22',
      assets: [],
    });

    assert.ok(!run.exists('data/architectures/records'));

    const page = run.read('docs/architectures/acme-corp/index.md');
    assert.match(page, /^---\ntitle: Acme - Cloud Native Platform\n/);
    assert.match(page, /\nsidebar_label: Acme Corp\n/);
    // The page is the source of truth: its front matter carries every
    // authored catalog field, and id/assets are derived from the directory.
    const frontMatter = parse(page.match(/^---\n([\s\S]*?)\n---\n/)[1]);
    assert.deepEqual(frontMatter.architecture, {
      organization: 'Acme Corp',
      summary: 'Acme Corp builds widgets.',
      industries: ['Retail', 'Logistics'],
      tags: [],
      projects: ['Kubernetes'],
      sourceUrl: 'https://github.com/cncf/endusers/issues/900',
      sourceIssue: 900,
      published: '2026-10-20',
      updated: '2026-10-22',
    });
    assert.match(
      page,
      /import CNCFProjectCard from '@site\/src\/components\/CNCFProjectCard';/,
    );
    assert.match(page, /reference architecture issue #900/);
    assert.match(page, /## Relevant CNCF projects/);
    assert.match(
      page,
      /<CNCFProjectCard name=\{"Kubernetes"\} since=\{"2019"\} version=\{"1\.30"\} description=\{"Core platform\."\} \/>/,
    );
    assert.match(page, /## Describe your organisation/);
    assert.match(page, /Acme Corp builds widgets\./);
    // Unanswered optional sections must not render at all.
    assert.doesNotMatch(page, /## Describe your entity and\/or team/);
  } finally {
    run.cleanup();
  }
});

test('renders every answered optional section in archetype order', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue(
      {},
      {
        'Describe your entity and/or team': 'The Platform team.',
        'Can you expand on why you are using those projects/services?':
          'They are battle-tested.',
        'What has worked well?': 'Autoscaling.',
        "What's next for your architecture? What are you looking to do next?":
          'Adopt Gateway API.',
      },
    ),
  });
  try {
    assert.equal(run.status, 0, run.stderr);
    const page = run.read('docs/architectures/acme-corp/index.md');
    const order = [
      '## Relevant CNCF projects',
      '## Describe your organisation',
      '## Describe your entity and/or team',
      '## Brief overview',
      '## Can you expand on why',
      '## What has worked well?',
      "## What's next",
    ].map((heading) => page.indexOf(heading));
    assert.ok(
      order.every((index, i) => i === 0 || index > order[i - 1]),
      `sections out of order: ${JSON.stringify(order)}`,
    );
  } finally {
    run.cleanup();
  }
});

test('mirrors a cncf/artwork project logo and falls back for other hosts', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue(
      {},
      {
        'Relevant CNCF Projects':
          'Kubernetes | https://raw.githubusercontent.com/cncf/artwork/main/projects/kubernetes/icon/color/kubernetes-icon-color.svg | 2019 | 1.30 | Core platform.\n' +
          'Widget Tool | https://example.com/logo.svg | | | Not a CNCF project.',
      },
    ),
    fetchResponses: {
      'https://raw.githubusercontent.com/cncf/artwork/main/projects/kubernetes/icon/color/kubernetes-icon-color.svg':
        { status: 200, body: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' },
    },
  });
  try {
    assert.equal(run.status, 0, run.stderr);
    assert.ok(
      run.exists(
        'static/img/cncf-projects/kubernetes-kubernetes-icon-color.svg',
      ),
    );
    const page = run.read('docs/architectures/acme-corp/index.md');
    assert.match(
      page,
      /logo=\{"\/img\/cncf-projects\/kubernetes-kubernetes-icon-color\.svg"\}/,
    );
    assert.match(page, /name=\{"Widget Tool"\}/);
    assert.doesNotMatch(page, /example\.com\/logo\.svg/);
  } finally {
    run.cleanup();
  }
});

test('disambiguates an id collision with an existing catalog entry', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue(),
    catalog: [
      {
        id: 'acme-corp',
        title: 'Acme - Existing Architecture',
        organization: 'Acme Corp',
        summary: '',
        industries: [],
        tags: [],
        projects: [],
        sourceUrl: 'https://github.com/cncf/architecture/tree/abc/acme',
        sourceCommit: 'a'.repeat(40),
        assets: [],
      },
    ],
  });
  try {
    assert.equal(run.status, 0, run.stderr);
    const catalog = run.readJson('data/architectures/catalog.json');
    assert.equal(catalog.length, 2);
    const ids = catalog.map((entry) => entry.id).sort();
    assert.deepEqual(ids, ['acme-corp', 'acme-corp-900']);
    assert.ok(run.exists('docs/architectures/acme-corp-900/index.md'));
  } finally {
    run.cleanup();
  }
});

// The importer regenerates the catalog from every page, so a page already in
// the tree that cannot yield a record would otherwise be dropped from the
// catalog silently by the import of an unrelated one.
test('refuses to regenerate the catalog over a page without front matter', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue(),
    files: { 'docs/architectures/legacy/index.md': '# Legacy\n' },
  });
  try {
    assert.notEqual(run.status, 0);
    assert.match(
      run.stderr,
      /Cannot regenerate the catalog: legacy\/index\.md: page has no YAML front matter mapping/,
    );
    assert.ok(!run.exists('data/architectures/catalog.json'));
  } finally {
    run.cleanup();
  }
});

test('fails closed with a clear error when a required field is unanswered', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue({}, { 'Organization or Team Name': undefined }),
  });
  try {
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /Organization or Team Name/);
  } finally {
    run.cleanup();
  }
});

test('rejects a payload that is missing an issue body', () => {
  const run = runImportArchitectureIssue({
    issue: { number: 1, title: '[Reference Architecture]: X' },
  });
  try {
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /does not look like an issue payload/);
  } finally {
    run.cleanup();
  }
});

test('accepts a webhook-shaped payload wrapped in an `issue` field', () => {
  const run = runImportArchitectureIssue({
    issue: { issue: fixtureIssue(), action: 'labeled' },
  });
  try {
    assert.equal(run.status, 0, run.stderr);
    assert.ok(run.exists('docs/architectures/acme-corp/index.md'));
  } finally {
    run.cleanup();
  }
});
// A submitter controls every free-text answer, and the generated page is
// compiled as MDX, where `{...}` is a JavaScript expression, a JSX element
// carries live React props, and a block-initial `import`/`export` is a
// top-level ESM statement. All three execute during the production build the
// submission workflow runs, and the JSX props then fire in visitors'
// browsers, so none may survive into the page.

test('neutralizes a brace expression in an answer', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue({}, { 'What has worked well?': 'Fine. {2 + 2}' }),
  });
  try {
    assert.equal(run.status, 0, run.stderr);
    const page = run.read('docs/architectures/acme-corp/index.md');
    assert.ok(!page.includes('{2 + 2}'), page);
    assert.match(page, /Fine\. &#123;2 \+ 2&#125;/);
  } finally {
    run.cleanup();
  }
});

test('neutralizes a JSX event handler in an answer', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue(
      {},
      { 'What has not worked well?': '<img src="x" onError={alert(1)} />' },
    ),
  });
  try {
    assert.equal(run.status, 0, run.stderr);
    const page = run.read('docs/architectures/acme-corp/index.md');
    assert.ok(!page.includes('<img'), page);
    assert.ok(!page.includes('onError={'), page);
  } finally {
    run.cleanup();
  }
});

test('neutralizes a top-level ESM statement in an answer', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue(
      {},
      {
        'Describe your organisation':
          'Acme Corp builds widgets.\n\nexport const pwn = 1;\n\nimport fs from "node:fs";',
      },
    ),
  });
  try {
    assert.equal(run.status, 0, run.stderr);
    const page = run.read('docs/architectures/acme-corp/index.md');
    assert.ok(!/^export const pwn/m.test(page), page);
    assert.ok(!/^import fs from/m.test(page), page);
    assert.match(page, /^&#101;xport const pwn = 1;$/m);
    assert.match(page, /^&#105;mport fs from "node:fs";$/m);
  } finally {
    run.cleanup();
  }
});

test('keeps the generated CNCFProjectCard import and cards intact', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue({}, { 'What has worked well?': 'Braces {here}.' }),
  });
  try {
    assert.equal(run.status, 0, run.stderr);
    const page = run.read('docs/architectures/acme-corp/index.md');
    // The escaping applies to submitted answers only; the page's own MDX
    // scaffolding is generated by this script and must still be active.
    assert.match(
      page,
      /^import CNCFProjectCard from '@site\/src\/components\/CNCFProjectCard';$/m,
    );
    assert.match(page, /<CNCFProjectCard name=\{"Kubernetes"\}/);
  } finally {
    run.cleanup();
  }
});

test('leaves a code snippet in an answer verbatim', () => {
  const snippet =
    'Our config:\n\n```yaml\nresources: { limits: { cpu: "1" } }\n```\n\nand `{"a": 1}` inline.';
  const run = runImportArchitectureIssue({
    issue: fixtureIssue({}, { 'What has worked well?': snippet }),
  });
  try {
    assert.equal(run.status, 0, run.stderr);
    const page = run.read('docs/architectures/acme-corp/index.md');
    assert.match(page, /resources: \{ limits: \{ cpu: "1" \} \}/);
    assert.match(page, /`\{"a": 1\}` inline\./);
  } finally {
    run.cleanup();
  }
});

test('keeps the catalog summary free of the escaping character references', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue(
      {},
      {
        'Describe your organisation': 'Acme runs {many} clusters, <10 regions.',
      },
    ),
  });
  try {
    assert.equal(run.status, 0, run.stderr);
    const [record] = run.readJson('data/architectures/catalog.json');
    assert.equal(record.summary, 'Acme runs {many} clusters, <10 regions.');
  } finally {
    run.cleanup();
  }
});

// How .github/workflows/architecture-submission.yml actually invokes the
// script: it sets no --issue-json, and the runner supplies GITHUB_EVENT_PATH.
test('falls back to GITHUB_EVENT_PATH when --issue-json is absent', () => {
  const run = runImportArchitectureIssue({
    issue: { issue: fixtureIssue(), action: 'labeled' },
    passIssueJson: false,
    env: { GITHUB_EVENT_PATH: '{issuePath}' },
  });
  try {
    assert.equal(run.status, 0, run.stderr);
    assert.ok(run.exists('docs/architectures/acme-corp/index.md'));
  } finally {
    run.cleanup();
  }
});

test('fails when neither --issue-json nor GITHUB_EVENT_PATH is set', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue(),
    passIssueJson: false,
  });
  try {
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /No issue JSON to read/);
  } finally {
    run.cleanup();
  }
});

// The workflow names the generated pull request from this value, so an
// unwritten or misspelled key silently degrades the PR title.
test('publishes the generated id to GITHUB_OUTPUT for the workflow', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue(),
    env: { GITHUB_OUTPUT: '{issuePath}.output' },
  });
  try {
    assert.equal(run.status, 0, run.stderr);
    assert.equal(
      readFileSync(`${run.issuePath}.output`, 'utf8'),
      'id=acme-corp\n',
    );
  } finally {
    run.cleanup();
  }
});

// The other half of that contract: not just that the key is written, but that
// nothing else can be.
//
// `$GITHUB_OUTPUT` is a line-oriented key=value file with no escaping for
// newlines, so a value carrying one ends its own assignment and starts a
// second. The value written here is `slugify()`'s output over the
// "Organization or Team Name" field -- a string any GitHub user can put in an
// issue body -- and the workflow that reads it,
// .github/workflows/architecture-submission.yml, runs with `contents: write`,
// `pull-requests: write` and `issues: write`. A forged second line would be a
// step output of the submitter's choosing inside that job.
//
// `slugify()` already prevents this, by reducing everything outside
// `[a-z0-9]` to `-`; a newline cannot survive it. Nothing held it to that.
// Widening its character class to `[^a-z0-9\n]` makes this exact body emit
// `id=acme\nmalicious-1\nid-pwned\n` -- three lines where the workflow expects
// one -- and leaves the whole unit suite green, because the test above spends
// a benign fixture name and asserts only the key spelling.
test('refuses to let an issue body forge extra GITHUB_OUTPUT lines', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue(
      {},
      { 'Organization or Team Name': 'Acme\nmalicious=1\nid=pwned' },
    ),
    env: { GITHUB_OUTPUT: '{issuePath}.output' },
  });
  try {
    assert.equal(run.status, 0, run.stderr);
    const written = readFileSync(`${run.issuePath}.output`, 'utf8');

    // Pinned exactly: the newlines collapse into the slug like any other
    // run of disallowed characters, rather than being dropped or escaped.
    assert.equal(written, 'id=acme-malicious-1-id-pwned\n');

    // Stated structurally as well, so an id scheme that legitimately changes
    // the slug above still has to keep the file to one assignment the
    // workflow can read back.
    assert.deepEqual(
      written.split('\n').filter((line) => line !== ''),
      [written.trimEnd()],
      'the importer wrote more than one line to $GITHUB_OUTPUT',
    );
    assert.match(written, /^id=[a-z0-9-]+\n$/);
  } finally {
    run.cleanup();
  }
});

test('names the unanswered required body section in the error', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue({}, { 'Describe your organisation': undefined }),
  });
  try {
    assert.notEqual(run.status, 0);
    assert.match(
      run.stderr,
      /Issue body is missing a response for "Describe your organisation"/,
    );
  } finally {
    run.cleanup();
  }
});

// An unanswered field still renders a `### <label>` heading, so a *missing*
// heading means the body was not produced by the current issue template —
// a hand-written issue, or one opened before a template rename.
test('fails when a template field heading is absent from the body entirely', () => {
  const body = issueBody(REQUIRED_ANSWERS)
    .split('### Industries')
    .join('### Industries (renamed)');
  const run = runImportArchitectureIssue({
    issue: fixtureIssue({ body }),
  });
  try {
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /Issue body is missing the "Industries" field/);
  } finally {
    run.cleanup();
  }
});

test('derives sourceUrl from the issue number when html_url is absent', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue({ html_url: undefined }),
  });
  try {
    assert.equal(run.status, 0, run.stderr);
    const [record] = run.readJson('data/architectures/catalog.json');
    assert.equal(
      record.sourceUrl,
      'https://github.com/cncf/endusers/issues/900',
    );
  } finally {
    run.cleanup();
  }
});

// An organization name of punctuation alone slugifies to the empty string.
// The id still has to be a usable route segment and filename, so it falls
// back to the issue number rather than producing `.md` with no stem.
test('falls back to an issue-number id when the org name has no slug characters', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue({}, { 'Organization or Team Name': '!!!' }),
  });
  try {
    assert.equal(run.status, 0, run.stderr);
    assert.ok(run.exists('docs/architectures/issue-900/index.md'));
    const catalog = run.readJson('data/architectures/catalog.json');
    assert.equal(catalog[0].id, 'issue-900');
    assert.equal(catalog[0].organization, '!!!');
  } finally {
    run.cleanup();
  }
});

test('falls back to an issue-number id even when a catalog already exists', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue({}, { 'Organization or Team Name': '!!!' }),
    catalog: [],
  });
  try {
    assert.equal(run.status, 0, run.stderr);
    assert.ok(run.exists('docs/architectures/issue-900/index.md'));
  } finally {
    run.cleanup();
  }
});

test('omits the projects section when no CNCF projects are listed', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue({}, { 'Relevant CNCF Projects': undefined }),
  });
  try {
    assert.equal(run.status, 0, run.stderr);
    const page = run.read('docs/architectures/acme-corp/index.md');
    assert.doesNotMatch(page, /## Relevant CNCF projects/);
    assert.doesNotMatch(page, /CNCFProjectCard name=/);
    const catalog = run.readJson('data/architectures/catalog.json');
    assert.deepEqual(catalog[0].projects, []);
    // The summary must still come from the first prose section.
    assert.equal(catalog[0].summary, 'Acme Corp builds widgets.');
  } finally {
    run.cleanup();
  }
});

test('skips blank and commented lines in the projects field', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue(
      {},
      {
        'Relevant CNCF Projects':
          '# Name | Logo URL | Using since | Current version | Description\n' +
          '\n' +
          'Kubernetes | | 2019 | 1.30 | Core platform.\n' +
          '   \n' +
          '| | | |\n' +
          'Prometheus',
      },
    ),
  });
  try {
    assert.equal(run.status, 0, run.stderr);
    const catalog = run.readJson('data/architectures/catalog.json');
    assert.deepEqual(catalog[0].projects, ['Kubernetes', 'Prometheus']);
    const page = run.read('docs/architectures/acme-corp/index.md');
    assert.doesNotMatch(page, /Logo URL/);
  } finally {
    run.cleanup();
  }
});

// The form's placeholder renders the one-project-per-line shape as code, so
// submitters paste the list inside a fence. The fence markers are markup and
// must not become catalog entries.
test('ignores code fences around the projects field', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue(
      {},
      {
        'Relevant CNCF Projects':
          '```text\n' +
          'Kubernetes | | | | Core platform.\n' +
          '\n' +
          'Prometheus\n' +
          '```',
      },
    ),
  });
  try {
    assert.equal(run.status, 0, run.stderr);
    const catalog = run.readJson('data/architectures/catalog.json');
    assert.deepEqual(catalog[0].projects, ['Kubernetes', 'Prometheus']);
    const page = run.read('docs/architectures/acme-corp/index.md');
    assert.doesNotMatch(page, /```/);
    assert.doesNotMatch(page, /CNCFProjectCard name=\{"```/);
  } finally {
    run.cleanup();
  }
});

// GitHub always emits `### <label>\n`, but a hand-edited body can end on a
// bare heading with no trailing newline; that block has no value to record.
test('ignores a trailing heading that has no response line', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue({ body: issueBody(REQUIRED_ANSWERS) + '### Dangling' }),
  });
  try {
    assert.equal(run.status, 0, run.stderr);
    const page = run.read('docs/architectures/acme-corp/index.md');
    assert.doesNotMatch(page, /Dangling/);
  } finally {
    run.cleanup();
  }
});

// A webhook payload carries `title`, but the script reads it through
// `String(issue.title ?? '')` so a payload without one cannot throw on a
// property access before the required-field check reports it. An untitled
// issue is a submission with nothing to name the page after, so it must be
// rejected by that check rather than importing as a page titled "".
test('rejects an issue payload that carries no title at all', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue({ title: undefined }),
  });
  try {
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /Missing required issue title/);
    assert.ok(!run.exists('data/architectures/catalog.json'));
  } finally {
    run.cleanup();
  }
});

// The catalog cards show the updated date and sort on it, so an issue that
// was never edited after it was opened still needs one.
test('falls back to the creation date when the issue has no updated_at', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue({ updated_at: undefined }),
  });
  try {
    assert.equal(run.status, 0, run.stderr);
    const [entry] = run.readJson('data/architectures/catalog.json');
    assert.equal(entry.published, '2026-10-20');
    assert.equal(entry.updated, '2026-10-20');
  } finally {
    run.cleanup();
  }
});

test('stores submitted tags with underscores written as spaces', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue({}, { Tags: 'private_cloud, ci-cd, cloud__native' }),
  });
  try {
    assert.equal(run.status, 0, run.stderr);
    const [entry] = run.readJson('data/architectures/catalog.json');
    assert.deepEqual(entry.tags, ['private cloud', 'ci-cd', 'cloud  native']);
  } finally {
    run.cleanup();
  }
});

test('rejects an issue payload without a valid created_at', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue({ created_at: 'not a date' }),
  });
  try {
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /missing a valid created_at timestamp/);
    assert.ok(!run.exists('data/architectures/catalog.json'));
  } finally {
    run.cleanup();
  }
});

// The disambiguation suffix must only be applied to an id a catalog entry
// already claims. A populated catalog that does not claim the slug has to
// leave it alone, or every submission after the first would import as
// `<slug>-<issue number>`.
test('keeps the slugified id when a populated catalog does not claim it', () => {
  const run = runImportArchitectureIssue({
    issue: fixtureIssue(),
    catalog: [
      {
        id: 'globex-inc',
        title: 'Globex - Existing Architecture',
        organization: 'Globex Inc',
        summary: '',
        industries: [],
        tags: [],
        projects: [],
        sourceUrl: 'https://github.com/cncf/architecture/tree/abc/globex',
        sourceCommit: 'b'.repeat(40),
        assets: [],
      },
    ],
  });
  try {
    assert.equal(run.status, 0, run.stderr);
    const catalog = run.readJson('data/architectures/catalog.json');
    assert.deepEqual(catalog.map((entry) => entry.id).sort(), [
      'acme-corp',
      'globex-inc',
    ]);
    assert.ok(run.exists('docs/architectures/acme-corp/index.md'));
    assert.ok(!run.exists('docs/architectures/acme-corp-900/index.md'));
  } finally {
    run.cleanup();
  }
});
