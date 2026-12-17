// Guards the one property that makes every other gate in this repository
// worth running: that a failing gate actually fails its job.
//
// `.github/workflows/ci.yml` carries the repository gate: its `validate`,
// `lint`, `e2e` and `e2e-coverage` jobs are what every pull request has to
// clear. Adding
// `continue-on-error: true` to any of them leaves every step running and every
// step reporting, and makes the job report success regardless. The same line on
// the `Run unit tests with coverage` step discards the unit suite and all four
// coverage thresholds on its own.
//
// ci.yml is not, however, the only workflow triggered by `pull_request`:
// `.github/workflows/codeql.yml` declares one too, path-filtered to the
// JS/TS sources and the workflow definitions. The scanners below have always
// read every file under `.github/workflows/`, so that job has always been in
// scope -- but this header and
// tests/validator-smoke-coverage.test.mjs both used to assert ci.yml's
// exclusivity in prose, and prose cannot go red. `PULL_REQUEST_WORKFLOWS`
// below replaces the claim with a recorded set that a new trigger fails
// against, so the premise this file reasons from is checked rather than
// remembered.
//
// Nothing else in the suite sees that. tests/coverage-gate-thresholds.test.mjs
// pins the threshold values and that ci.yml runs the gate command; both survive
// the exit code being ignored. tests/workflow-scripts.test.mjs asks whether a
// command is *run* by some workflow, and `continue-on-error` does not stop it
// being run.
//
// The allowlist below follows the FLOORS convention in
// coverage-gate-thresholds.test.mjs: a legitimate future non-gating job stays
// possible, but it has to be argued for here rather than slipped in as one line
// of YAML. The staleness guard forces an entry to be deleted once its job stops
// opting out, so the allowlist cannot quietly outlive the exemption.
import assert from 'node:assert/strict';
import test from 'node:test';

import { workflowMap } from './helpers-workflows.mjs';

// `<workflow>#<job>` → why that job is allowed to swallow its own failure.
// Empty since e2e-coverage became gating; the map and its stale-entry test
// stay so a future opt-out has to be recorded here with a reason.
const NON_GATING_JOBS = new Map([]);

// Jobs of ci.yml that are the pull_request gate. Named rather than derived so
// that deleting one fails as loudly as disarming one.
const REQUIRED_CI_JOBS = ['validate', 'lint', 'e2e', 'e2e-coverage'];

// `<workflow>` → what that workflow contributes to the pull_request gate.
//
// Recorded rather than asserted in prose, for the reason the header gives: the
// comment that said ci.yml was the only `pull_request` trigger outlived
// codeql.yml gaining one, and no test could have noticed. A workflow that
// starts or stops running on pull requests now fails the comparison below
// until it is recorded here with what it gates, which is the same bargain
// NON_GATING_JOBS strikes for `continue-on-error`.
const PULL_REQUEST_WORKFLOWS = new Map([
  [
    'ci.yml',
    'The repository gate: the validate, lint, e2e and e2e-coverage jobs ' +
      'named in REQUIRED_CI_JOBS.',
  ],
  [
    'codeql.yml',
    'CodeQL analysis, path-filtered to the JS/TS sources, the package ' +
      'manifests and the workflow definitions.',
  ],
  [
    'dependabot-automerge.yml',
    'Gates nothing: it only arms auto-merge on lockfile-only patch or minor ' +
      'Dependabot updates, which then wait on the ci.yml gate in the merge ' +
      'queue.',
  ],
  [
    'mutation.yml',
    'StrykerJS mutation testing, path-filtered to src/ and scripts/lib/ ' +
      'source files changed by the pull request.',
  ],
]);

const workflows = workflowMap();

// A `continue-on-error` is "declared" unless it is pinned off. The field
// accepts an expression, so anything that is not literally false — including
// `${{ ... }}`, which can evaluate to true at run time — counts as opting out.
function optsOutOfFailure(value) {
  if (value === undefined || value === null) return false;
  if (typeof value === 'boolean') return value;
  return String(value).trim().toLowerCase() !== 'false';
}

// The scanners below take the parsed workflows as an argument rather
// than closing over the repository's own, so the violation each one exists to
// report can be exercised against a fixture. A guard whose failure path never
// runs is a guard nobody has checked.

// `on:` is three shapes in the schema -- a mapping, a bare string, or a
// sequence -- and a fourth by accident: YAML 1.1 reads the unquoted key `on`
// as the boolean `true`, so a parser that follows it files the whole block
// under `true` instead. All four are read here because which one a workflow
// happens to use is not the contract being guarded.
function triggerNames(workflow) {
  const on = workflow?.on ?? workflow?.true;
  if (typeof on === 'string') return [on];
  if (Array.isArray(on)) return on.filter((name) => typeof name === 'string');
  return Object.keys(on ?? {});
}

function pullRequestWorkflows(parsedWorkflows) {
  return [...parsedWorkflows]
    .filter(([, workflow]) => triggerNames(workflow).includes('pull_request'))
    .map(([file]) => file)
    .sort();
}

function jobEntries(parsedWorkflows) {
  const entries = [];
  for (const [file, workflow] of parsedWorkflows) {
    for (const [name, job] of Object.entries(workflow?.jobs ?? {})) {
      entries.push({ key: `${file}#${name}`, file, name, job });
    }
  }
  return entries;
}

function optedOutJobs(parsedWorkflows) {
  return jobEntries(parsedWorkflows)
    .filter(({ job }) => optsOutOfFailure(job?.['continue-on-error']))
    .map(({ key }) => key)
    .sort();
}

function suppressingSteps(parsedWorkflows, allowlist) {
  const offenders = [];
  for (const { key, job } of jobEntries(parsedWorkflows)) {
    if (allowlist.has(key)) continue;
    for (const step of job?.steps ?? []) {
      if (!optsOutOfFailure(step?.['continue-on-error'])) continue;
      offenders.push(`${key} → ${step.name ?? step.uses ?? step.run ?? '?'}`);
    }
  }
  return offenders;
}

function staleAllowlistEntries(parsedWorkflows, allowlist) {
  const stale = [];
  for (const key of allowlist.keys()) {
    const [file, name] = key.split('#');
    const job = parsedWorkflows.get(file)?.jobs?.[name];
    if (!job) {
      stale.push(`${key} (no such job)`);
      continue;
    }
    if (!optsOutOfFailure(job['continue-on-error'])) {
      stale.push(`${key} (no longer opts out — delete this entry)`);
    }
  }
  return stale;
}

// Smallest shape the scanners read: one workflow, one job, optional steps.
function fixture(jobs) {
  return new Map([['fixture.yml', { jobs }]]);
}

test('every workflow parses and ci.yml still defines its gating jobs', () => {
  assert.ok(workflows.size > 0, 'no workflows found under .github/workflows');

  const ci = workflows.get('ci.yml');
  assert.ok(ci, 'ci.yml is missing; it carries the repository gate');
  assert.deepEqual(
    triggerNames(ci).includes('pull_request'),
    true,
    'ci.yml must stay triggered by pull_request',
  );

  const missing = REQUIRED_CI_JOBS.filter((name) => !ci.jobs?.[name]);
  assert.deepEqual(missing, [], 'gating jobs removed from ci.yml');
});

test('every pull_request-triggered workflow is recorded as part of the gate', () => {
  assert.deepEqual(
    pullRequestWorkflows(workflows),
    [...PULL_REQUEST_WORKFLOWS.keys()].sort(),
    'the set of workflows triggered by pull_request no longer matches ' +
      'PULL_REQUEST_WORKFLOWS; record the new one with what it gates, or ' +
      'delete the entry for the one that stopped running on pull requests',
  );
});

test('every recorded pull_request workflow exists and says what it gates', () => {
  for (const [file, reason] of PULL_REQUEST_WORKFLOWS) {
    assert.ok(
      workflows.has(file),
      `PULL_REQUEST_WORKFLOWS names ${file}, which is not under .github/workflows`,
    );
    assert.ok(
      typeof reason === 'string' && reason.length > 0,
      `PULL_REQUEST_WORKFLOWS entry ${file} must record what it contributes`,
    );
  }
});

test('mutation testing only starts on pull requests with mutable source changes', () => {
  const mutation = workflows.get('mutation.yml');
  const triggers = mutation.on ?? mutation.true;
  assert.deepEqual(triggers.pull_request.paths, [
    'src/**/*.js',
    'src/**/*.mjs',
    'scripts/lib/**/*.mjs',
  ]);
  assert.ok(Object.hasOwn(triggers, 'workflow_dispatch'));
});

test('only allowlisted jobs opt out of failing', () => {
  assert.deepEqual(
    optedOutJobs(workflows),
    [...NON_GATING_JOBS.keys()].sort(),
    'a job gained or lost continue-on-error; a gating job that swallows its ' +
      'own failure reports success no matter what its steps do',
  );
});

test("ci.yml's gating jobs are gating", () => {
  // Redundant with the allowlist comparison by construction, but it names the
  // three jobs explicitly so the failure message points straight at the gate
  // that was disarmed rather than at a set difference.
  const ci = workflows.get('ci.yml');
  for (const name of REQUIRED_CI_JOBS) {
    assert.equal(
      optsOutOfFailure(ci.jobs[name]?.['continue-on-error']),
      false,
      `ci.yml job "${name}" must fail the run when it fails`,
    );
  }
});

test('no step inside a gating job suppresses its own failure', () => {
  // A step-level opt-out is the narrower version of the same hole: one line on
  // "Run unit tests with coverage" discards the unit suite and all four
  // coverage thresholds while the job still reports success.
  assert.deepEqual(
    suppressingSteps(workflows, NON_GATING_JOBS),
    [],
    'steps of gating jobs that ignore failure',
  );
});

test('the non-gating allowlist does not outlive its jobs', () => {
  for (const [key, reason] of NON_GATING_JOBS) {
    assert.ok(
      typeof reason === 'string' && reason.length > 0,
      `allowlist entry ${key} must record why the job is exempt`,
    );
  }
  assert.deepEqual(
    staleAllowlistEntries(workflows, NON_GATING_JOBS),
    [],
    'stale entries in NON_GATING_JOBS',
  );
});

test('optsOutOfFailure reads an absent, pinned-off and expression value', () => {
  // `continue-on-error` accepts an expression, so only a literal false is a
  // guarantee. Anything else can evaluate to true at run time and has to count
  // as opting out, or the guard is bypassed by writing `${{ true }}`.
  assert.equal(optsOutOfFailure(undefined), false);
  assert.equal(optsOutOfFailure(null), false);
  assert.equal(optsOutOfFailure(false), false);
  assert.equal(optsOutOfFailure('false'), false);
  assert.equal(optsOutOfFailure(' FALSE '), false);
  assert.equal(optsOutOfFailure(true), true);
  assert.equal(optsOutOfFailure("${{ github.event_name == 'push' }}"), true);
});

test('triggerNames reads every shape `on:` can parse to', () => {
  // A mapping, which is what every workflow in this repository uses.
  assert.deepEqual(triggerNames({ on: { pull_request: null, push: null } }), [
    'pull_request',
    'push',
  ]);
  // A bare string and a sequence: both legal, and both would read as zero
  // triggers under an Object.keys() that assumed a mapping.
  assert.deepEqual(triggerNames({ on: 'pull_request' }), ['pull_request']);
  assert.deepEqual(triggerNames({ on: ['push', 'pull_request'] }), [
    'push',
    'pull_request',
  ]);
  assert.deepEqual(triggerNames({ on: ['push', 7] }), ['push']);
  // YAML 1.1 turns the unquoted key `on` into the boolean true.
  assert.deepEqual(triggerNames({ true: { pull_request: null } }), [
    'pull_request',
  ]);
  // A workflow with no triggers at all must not throw.
  assert.deepEqual(triggerNames({}), []);
  assert.deepEqual(triggerNames(undefined), []);
});

test('pullRequestWorkflows reports a trigger gained and one lost', () => {
  const triggered = new Map([
    ['ci.yml', { on: { pull_request: null } }],
    ['nightly.yml', { on: { schedule: [] } }],
  ]);
  assert.deepEqual(pullRequestWorkflows(triggered), ['ci.yml']);

  // The case this guard exists for: a second workflow quietly starts running
  // on pull requests, as codeql.yml did.
  assert.deepEqual(
    pullRequestWorkflows(
      new Map([...triggered, ['codeql.yml', { on: { pull_request: null } }]]),
    ),
    ['ci.yml', 'codeql.yml'],
  );

  // And the other direction, which leaves a recorded entry describing a gate
  // that no longer runs.
  assert.deepEqual(
    pullRequestWorkflows(new Map([['ci.yml', { on: { push: null } }]])),
    [],
  );
});

test('optedOutJobs reports a job that gained continue-on-error', () => {
  assert.deepEqual(optedOutJobs(fixture({ gate: {} })), []);
  assert.deepEqual(
    optedOutJobs(fixture({ gate: { 'continue-on-error': true }, other: {} })),
    ['fixture.yml#gate'],
  );
});

test('suppressingSteps names the step, and skips allowlisted jobs', () => {
  const jobs = {
    gate: {
      steps: [
        { name: 'Install dependencies' },
        { name: 'Run unit tests with coverage', 'continue-on-error': true },
        { uses: 'actions/upload-artifact@v7', 'continue-on-error': 'true' },
        { run: 'npm run build', 'continue-on-error': true },
        { 'continue-on-error': true },
      ],
    },
  };
  assert.deepEqual(suppressingSteps(fixture(jobs), new Map()), [
    'fixture.yml#gate → Run unit tests with coverage',
    'fixture.yml#gate → actions/upload-artifact@v7',
    'fixture.yml#gate → npm run build',
    'fixture.yml#gate → ?',
  ]);

  // An allowlisted job is non-gating as a whole, so its steps are its own
  // business; scanning them would force an exemption to be written twice.
  assert.deepEqual(
    suppressingSteps(fixture(jobs), new Map([['fixture.yml#gate', 'why']])),
    [],
  );

  // A job with no steps at all must not throw.
  assert.deepEqual(suppressingSteps(fixture({ gate: {} }), new Map()), []);
});

test('staleAllowlistEntries catches a deleted job and a revoked opt-out', () => {
  const allowlist = new Map([['fixture.yml#advisory', 'why']]);
  assert.deepEqual(
    staleAllowlistEntries(
      fixture({ advisory: { 'continue-on-error': true } }),
      allowlist,
    ),
    [],
  );
  assert.deepEqual(
    staleAllowlistEntries(fixture({ advisory: {} }), allowlist),
    ['fixture.yml#advisory (no longer opts out — delete this entry)'],
  );
  assert.deepEqual(staleAllowlistEntries(fixture({}), allowlist), [
    'fixture.yml#advisory (no such job)',
  ]);
});
