# ADR 0011: Content-only pull requests use focused validation

- **Status**: Accepted
- **Status note**: Amended 2026-10-30: on the document-only path, formatting and
  spelling are reported as advisory annotations instead of failing the check,
  Markdown no longer requires hard-wrapped prose, and formatting drift on `main`
  is repaired by an automated pull request; see
  [Amendment: advisory formatting and spelling](#amendment-advisory-formatting-and-spelling-2026-10-30).
  Amended 2026-11-01: the browser jobs are skipped on the document-only
  classification alone and no longer wait for the validation and lint jobs; see
  [Amendment: browser jobs run alongside validation](#amendment-browser-jobs-run-alongside-validation-2026-11-01).
  Amended 2026-12-07: `.github`-only changes also skip browser tests, and
  mutation testing starts only for mutable source changes; see
  [Amendment: skip unrelated tests for GitHub configuration changes](#amendment-skip-unrelated-tests-for-github-configuration-changes-2026-12-07).
- **Date**: 2026-10-29
- **Related**:
  [ADR 0008](./0008-scope-agent-findings-to-user-observable-change.md),
  [ADR 0009](./0009-refresh-generated-data-only-on-content-change.md),
  [ADR 0010](./0010-architecture-pages-are-the-metadata-source.md)

## Context

Every pull request currently runs the repository-wide validation and lint
workflows, the full end-to-end suite, and end-to-end coverage. That includes
unit coverage thresholds, data validators, and code checks even when a
contributor changes only authored documentation. The production build is useful
for documentation changes because it catches broken internal links and invalid
content, but the code and browser suites provide little additional value for a
prose-only change.

Contributors updating end-user documentation should not need to understand
unrelated data pipelines or wait for broad test suites. At the same time,
generated content and mixed changes must keep the checks that validate their
sources and outputs. This decision covers human-maintained documents, not
generated data or pages such as imported architecture pages and generated
catalog content. Updates to generated case-study or radar-report data and other
generated snapshots remain on their existing validation path.

## Decision drivers

- Keep changes to end-user documentation easy to contribute and review.
- Catch formatting, spelling, Markdown, document-contract, and internal-link
  regressions before publication.
- Preserve full validation for code, data, generated content, and mixed changes.
- Preserve the required check names and the merge-queue contract.
- Make uncertain change classification take the safe, full-validation path.
- Do not lower or change any existing coverage or quality thresholds.

## Options considered

1. **Run the existing full workflow for every pull request.** This is simple and
   safe, but requires documentation-only changes to pass unrelated unit, data,
   lint, and browser suites. Rejected because it imposes avoidable contributor
   friction.
2. **Use focused checks for authored-document-only changes and retain full
   checks otherwise.** This keeps the production build and relevant content
   checks while skipping suites that do not exercise prose. Chosen.
3. **Skip CI or the production build for documentation-only changes.** This is
   the fastest option, but can publish broken internal links or invalid
   documentation. Rejected.

## Decision

The CI workflow will classify the changed paths and use two validation paths.

### Authored-document-only changes

A pull request qualifies only when every changed path is a human-maintained
Markdown or MDX document. This includes authored documentation, blog posts,
ADRs, and repository guidance. Generated pages and snapshots are not eligible.
Any code, test, workflow, configuration, data, generated file, non-document
asset, or other unrecognized path makes the change ineligible; a mixed change
uses full validation.

For eligible changes:

- Run formatting, spelling, and Markdown checks on the changed documents.
- Run the applicable document-contract checks, including checks for Markdown
  references and documentation structure.
- Build the production site to validate the rendered content and internal links.
- Skip full unit coverage, data validators unrelated to changed documents, broad
  code lint/duplication/unused checks, and browser tests and coverage.

The exact generated paths and document-contract checks will be maintained
explicitly in the classifier and workflow. Content authored from generated data
remains subject to its existing data validation lane; changes to generated data
or generated outputs always use full validation.

### All other changes

Code, test, workflow, configuration, data, generated-content, mixed, and
unrecognized changes continue to run full validation and lint. End-to-end and
end-to-end coverage checks run except for authored-document-only changes and
`.github`-only changes (see the amendments below). Mutation testing runs for
pull requests that change mutable source files under `src/` or `scripts/lib/`.
Manual workflow dispatch also keeps the full validation path.

The classifier must support both `pull_request` and `merge_group` events. It
must evaluate the complete applicable diff, including additions, deletions, and
renames. If it cannot determine the changed paths or whether an output is
generated, it must select full validation.

The existing required check names remain stable. For document-only changes, the
required validation check still runs the focused content checks and production
build, and the lint check runs the changed-document checks. Browser jobs are
skipped on the document-only classification (see the amendment of 2026-11-01;
they originally also ran whenever the content-validation path failed). The merge
queue must apply the same classification and safety rules.

## Implementation plan

1. Add and test a change classifier for authored-document-only, generated,
   mixed, code, unknown, and merge-queue diffs. Default classification failures
   to full validation.
2. Adapt the existing CI jobs to use the classifier while retaining their
   required check names. Keep the production build and content-specific checks
   on the document-only path; skip only the unrelated broad suites.
3. Update contributor guidance to explain which checks run for document-only
   changes and when the full suite applies.
4. Verify both paths, including merge-queue behavior, and ensure the
   document-only path cannot pass when its build or focused checks fail.

## Consequences

- A prose-only contribution receives formatting, spelling, Markdown,
  document-contract, and production-build validation without waiting on broad
  code and browser suites.
- Generated-data changes and changes that mix content with code or data retain
  the current full checks.
- Change classification becomes part of the CI trust boundary. Unknown paths,
  missing diff information, or uncertain generated-file status must never
  silently skip validation.
- This decision changes which checks run by change type; it does not change test
  coverage requirements or any other frozen threshold.

## Amendment: advisory formatting and spelling (2026-10-30)

The focused path still failed the contributions it was meant to ease. A page
edited in the GitHub web editor is never hard-wrapped at 80 columns, so the
Prettier check (`proseWrap: always`) failed every such change, most recently
[#2005](https://github.com/cncf/endusers/pull/2005), which a maintainer had to
force-merge and repair in [#2008](https://github.com/cncf/endusers/pull/2008).
Spelling failed on proper nouns that a new User Group page legitimately
introduces. Neither failure is a defect an end user can observe, and both are
mechanical to repair, so they should not stand between a contributor and a
merge. The DCO is not a hurdle here: the repository requires sign-off on web
commits, so the web editor adds the trailer itself.

### What changes

1. Markdown and MDX files use `proseWrap: preserve`. Prettier accepts prose
   either wrapped or unwrapped and still normalizes everything else (lists,
   emphasis, tables, blockquote continuation). Code files keep their settings.
2. On the document-only path, Prettier and cspell are advisory. Their findings
   are surfaced as GitHub workflow annotations on the changed lines and in the
   step summary, with the one-line fix for each (`npm run fix:format`, or a
   `cspell:ignore` comment for a genuine proper noun), and they do not fail the
   "Lint repository" check. markdownlint, the document-contract suites and the
   production build still block, because what they catch does render wrong.
3. The full path is unchanged: every other change still fails on formatting and
   spelling as before.
4. Formatting drift that reaches `main` through the advisory path is repaired by
   a `format-documents` workflow. It runs on every push to `main` that touches
   an authored document and on a weekly schedule, formats the authored document
   paths with the repository Prettier configuration (so `.prettierignore` still
   protects `blog/`), and opens or refreshes a single `chore: format documents`
   pull request through the existing `open-automation-pr` action when anything
   changed. That pull request is itself document-only and merges through the
   focused path.

### Effects

- A contributor editing a page in the web editor can merge with unwrapped prose
  and an unlisted proper noun; the formatting is normalized shortly after by the
  automation pull request, and the spelling warning stays visible to the
  reviewer on the pull request.
- `main` may carry unformatted prose for the minutes between a merge and the
  repair pull request. `npm run check:format` on a fresh clone can therefore
  fail until that pull request lands; `npm run fix:format` restores it.
- Advisory does not mean unchecked: the annotations appear on the pull request
  and a reviewer can still ask for the fix. The classifier, the blocking
  contract suites and the production build remain the trust boundary.
- No frozen threshold changes. This amendment narrows which focused-path
  findings block; it does not alter coverage, mutation or clone gates.

## Amendment: browser jobs run alongside validation (2026-11-01)

The original decision let the browser jobs skip only when the focused
content-validation path succeeded, so `e2e` and `e2e-coverage` declared
`needs: [validate, lint]` and read `validate`'s result. That made the two
browser jobs wait for the whole validation job on every full-path pull request
as well, putting the unit coverage gate, the dependency audit and the production
build on the browser suites' critical path. In a representative run the
validation job took two and a half minutes and the end-to-end coverage job then
took another six and a half, so a full-path pull request waited around nine
minutes of serial work after the runner queue for a set of jobs whose longest
member needs about six and a half.

The fallback the dependency implemented protected nothing. A document-only pull
request whose focused validation fails is already red on the required
"Validate repository" check and cannot merge; running the browser suites as well
adds a second signal to a decision that is already made.

### What changes in the browser jobs

1. `e2e` and `e2e-coverage` depend on `classify` alone and skip when, and only
   when, it classified the change as document-only. They start at the same time
   as `validate` and `lint`.
2. The sentence in the decision that read "Browser jobs may be skipped only when
   that required content-validation path succeeds" is replaced by "Browser jobs
   are skipped on the document-only classification".
3. The required check names, the classifier and its fail-safe toward full
   validation are unchanged. A classifier that fails writes no
   `document_only` output, so the browser jobs still run.

### Effects on pull requests

- A full-path pull request's wall time drops by the duration of the validation
  job, since the browser jobs no longer follow it.
- A document-only pull request whose focused checks fail shows one red required
  check instead of one red check and two green browser suites.
- `tests/content-only-ci-workflow.test.mjs` binds the new shape: either browser
  job depending on `validate` or `lint` again fails the suite.

## Amendment: skip unrelated tests for GitHub configuration changes (2026-12-07)

Changes confined to `.github/` update CI workflows, composite actions, or
repository automation; they do not change the rendered site. Running the two
Playwright suites against the site therefore adds time without validating those
changes. The mutation workflow also used to start for every pull request, install
dependencies, and then exit without mutating anything when no mutable source
file had changed.

### What changes for GitHub-only changes

1. The path classifier emits a separate `.github`-only result for non-empty
   pull-request and merge-queue diffs whose every changed path is under
   `.github/`. Mixed, malformed, or unclassifiable changes are not eligible.
2. The `e2e` and `e2e-coverage` jobs skip on a positive document-only or
   `.github`-only classification. A failed classifier still runs both browser
   jobs. The required validation and lint jobs remain unchanged, and CodeQL
   continues to analyze workflow and composite-action changes.
3. The mutation workflow's pull-request trigger is path-filtered to the
   JavaScript and MJS files it can mutate under `src/` and `scripts/lib/`.
   Manual dispatch still runs the full mutation set.

### Effects for GitHub-only pull requests

- Workflow-only and action-only pull requests no longer wait for unrelated
  browser suites or a mutation job that has no eligible source to mutate.
- Workflow validation, repository lint, CodeQL, required check names, and the
  classifier's fail-safe behavior remain in place.
- Mixed changes and changes outside `.github/` retain the browser suites;
  source changes still trigger mutation testing.
