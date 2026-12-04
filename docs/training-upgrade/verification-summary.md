# Verification summary — Review 2

**Status: interactive review verified; complete-application integration remains pending.** The supplied application is a subsystem export, not a bootable copy of the full product. No live employee, assignment, attempt, completion or payroll record was changed.

## Results

| Check | Result | Evidence |
| --- | --- | --- |
| Backend package, registry, permission and Guide service/controller tests | **34 passed** | `docs/verification-backend.txt`; test sources in `repo/backend/src/training-packages/__tests__/` |
| Actual Guide deck, source presentation and media components | **31 passed** | `verification/guide-review-results.json` |
| Actual graded quiz component and learner/editor normalization | **21 passed** | `verification/quiz-review-results.json` |
| Actual import/review/publish component | **12 passed** | `verification/importer-review-results.json` |
| New optional decision explorer and media/deck integration | **14 passed** | `verification/interactions-review-results.json` |
| Pilot source preservation and proposed example checks | **6 passed** | `modules/verify-content.mjs`; `verification/content-fidelity-results.txt` |
| Crisis source preservation and optional-content checks | **8 passed** | `modules/crisis/verify-crisis-content.mjs`; `verification/crisis-content-results.json` |
| Mandated Reporting and prior review flows in Chromium | **26 passed** | `verification/browser-review-results.json` |
| Crisis flows, independent course resume, import, media and responsive interaction | **30 passed** | `verification/crisis-browser-review-results.json` |
| Automated accessibility across 12 existing and 10 Crisis states | **0 reported violations** | `verification/accessibility-review-results.json`; `verification/crisis-accessibility-review-results.json` |
| Integration-file Vue script/template compilation | **5 passed** | `verification/integration-sfc-check.json` |

There are **112 targeted backend/component tests**, **14 source-fidelity checks**, and **56 browser checks**. Source, browser and syntax checks are reported separately rather than counted as additional unit tests. The unchanged graded-quiz and integration-file checks retain their Review 1 reports; the updated Guide, importer, backend and decision suites were run during Review 2. Reports describe actual tested boundaries, not production certification.

## What the checks establish

### Reading, reflection and resume

The pilot's 13 original source sections, all exact section HTML hashes, the complete original definition, 12 required readings and 10 questions remain intact. The player presents every required activity and does not treat merely visiting a page as completion. A multi-page reading saves on its final page. Optional material does not become a new completion requirement.

Tests exercise required-reading and reflection gates, completion only after all 22 required activities, failed saves with retained input, retry, offline/reconnect simulation and reload/Continue at the saved slide. A full unseeded browser run completed the pilot while choosing non-suggested reflection responses, confirming that the original reflection model has not acquired a pass/fail gate.

Exact-place checkpoints are separate from progress and use the enrolled course revision. Queued or returning saves from a previous enrollment are ignored. Invalid/stale checkpoints cannot change completion. The final boundary tests send the actual UI request body through both employee and pre-hire controllers: authorized scope is resolved before the `agencyId` envelope is removed, and unknown checkpoint fields still reject.

The Crisis package preserves all 20 source section objects and HTML hashes, its original metadata/definition, 11 required readings and eight original reflection questions. A full unseeded browser run reaches completion after the original 19 required activities while skipping the four proposed decision explorers and choosing non-suggested original reflection responses. Exploring supplementary choices neither awards required progress nor adds a pass/fail gate.

Fresh courses begin at the first authored block, including optional practice. Existing progress and valid checkpoints retain priority. Component checks cover that distinction and the unchanged first-unfinished fallback. Browser checks switch between the two real-source courses, reload, and verify that their saved progress and reflection feedback remain independent. The standalone adapters capture the target course before asynchronous writes to prevent course-switch cross-writes.

### New decision activities and illustration

The actual `TrainingDecisionExplorer` is exercised for keyboard selection, focused feedback, reset, compare-all text access, source opening, plain-text rendering, responsive layout and dark appearance. The four Crisis cases contain twelve distinct explanations. They are optional teaching blocks, not graded quiz submissions or new acknowledgments.

The illustrated introduction and in-course image load from the self-contained HTML. The browser also imports the original Crisis JSON, reviews and publishes it locally, then opens its image in the actual shared deck. A review-only resolver maps its unchanged public asset reference to the embedded raster image, without rewriting the staged package/hash. Component checks verify that ordinary application URLs retain their behavior and that untrusted inline data and SVG data URLs are rejected.

### Assessments and history

The graded example uses the actual existing `QuizForm` with a synthetic scoring adapter in the HTML. Component checks cover backend-authoritative results, attempt limits, duplicate-click protection, retained selections after transport failure, retry, stale module responses and feedback sanitization. Learner normalization preserves original answer order and required score/attempt metadata without introducing answer keys into the normalized learner shape.

The browser demonstrates an unsuccessful attempt followed by a successful retry while retaining the prior synthetic attempt. This does not establish version-bound grading or server submission idempotency for the original Block LMS. Those existing backend limitations are documented in `inspection-and-gaps.md` and remain outside package v1.

### Packages, versions and permissions

The backend checks valid pilot/example packages, unsupported block/completion/version rejection, source hashes, safe HTML, unique identity, tenant scope, immutable staged drafts, reviewed-hash publication, repeated publication and current source conflicts. Packages cannot make themselves required onboarding or force a learner into a new edition.

Schema 1.1 adds only the proposed `decision_explorer` block; both 1.0 and 1.1 remain accepted. The original 1.0 structural schema is byte-for-byte unchanged. Runtime and JSON Schema validation pass for the actual Crisis package, while the existing pilot/example remain valid under 1.0. Schema 1.0 rejects the new interaction. New checks reject duplicate choices, unknown/graded/required fields, unsafe markup and unresolved source references. Service verification confirms that the new activity creates no attempt, score or completion requirement. See `verification/schema-v1.1-results.json`.

Publication changes future starts. Existing enrollment content and attempts remain pinned. Active assigned enrollments are reused across releases rather than replaced. Completed records cannot be rewritten by another submit or checkpoint.

Permission tests exercise the actual controllers with narrowly substituted dependencies: current user resolution, inactive/archived/terminated denial, management authority and cross-company/user checkpoint denial. They prove these code paths call and respect their contract-shaped dependencies. They do not verify the omitted real authorization helpers or a real MySQL configuration.

The importer component checks upload/validate/stage/reload/preview/review/publish, exact staged hashes, denied operations, stale-source conflicts, agency changes during asynchronous operations and server-required policy approval. Its preview child is isolated in these tests; the actual deck is exercised separately.

## Browser, layout and accessibility

The HTML was opened from a local `file://` path with JavaScript enabled. The tested core courses made **no external API, font or media requests** and produced **no browser JavaScript errors**. It embeds the compiled Vue runtime, the actual shared components, supplied fonts/visual assets and the proposed Crisis illustration. External resource links remain ordinary external links.

The browser flows check desktop and 390-pixel mobile widths, source modal opening/Escape, native course-outline disclosure, button-operated slides, the full-text slide alternative, the honest missing-video state and a review menu that does not overlap desktop or mobile lesson controls. A separate bottom utility bar reserves space for the review controls without changing the actual application's navigation positioning. Selected screenshots are in `verification/screenshots/` and were visually inspected.

The axe-core scans cover WCAG 2 A/AA, 2.1 A/AA and 2.2 AA automated rules in 22 representative states. They report no violations. Image/overlay contrast on the desktop dashboard, Mandated introduction and Crisis introductions remains an automated **incomplete** result; these areas were visually inspected, but this is not a formal contrast certification. Complete keyboard and assistive-technology review in the integrated app is still required. Automated rules cannot establish accessibility compliance by themselves.

## Reproduce the checks

Use the provided frontend and backend package scripts described in `frontend-integration.md` and `backend-integration.md`. The source-fidelity check runs from the handoff folder:

```bash
node modules/verify-content.mjs
node modules/crisis/verify-crisis-content.mjs
```

For standalone browser checks, install test-only dependencies in the handoff folder:

```bash
npm install --no-save --package-lock=false playwright axe-core
npx playwright install chromium
node verification/browser-review.mjs
node verification/accessibility-review.mjs
node verification/crisis-browser-review.mjs
node verification/crisis-accessibility-review.mjs
```

The browser scripts use `review/PlotLine-Training-Review.html` by default and accept another HTML path as the first argument. `CHROMIUM_PATH` can select an installed Chromium executable; `PLOTLINE_AXE_PATH` can select an existing `axe.min.js`. These dependencies and downloaded browsers are not packaged with the deliverable. An optional runtime discovery fallback in the scripts was used only in the preparation environment.

Preparation used Node 24.22.3, Vue 3.5.26, Vite 5.4.21, Vitest 4.0.18, Vue Test Utils 2.4.6, jsdom 27.4.0 and axe-core 4.11.1. The supplied backend declares Node 22.x; use that supported runtime for full-application staging. The application dependency manifests were not upgraded as part of the training changes.

## Remaining integration gates

1. Merge into the complete compatible checkout; run its normal frontend and backend build/start paths. Confirm migration number 1607 is free before applying the additive migration. Keep the feature flag off until the migration is installed.
2. Use synthetic employees, pre-hires and managers in two agencies to exercise real authentication, session/token expiry, authorization and organization switching. Verify denied cross-agency operations do not write rows.
3. Capture enrollment, assignment, attempt and completion counts before import/publication. Confirm the operations add only registry/draft/release/checkpoint data and do not rewrite existing records. Open an existing in-progress course after publication and verify its pinned content and fallback resume behavior.
4. Verify real MySQL transaction locking, concurrent draft/publication/start requests, source updates during publication, version conflicts and request-size configuration. Test the off-flag path and the rollback limitations documented in `backend-integration.md`.
5. Finish a real synthetic guide enrollment through reading, reflection, completion and existing time/heartbeat endpoints. Confirm onboarding/payroll accounting against its existing ledger and ensure a resumed/completed course does not create duplicate accounting.
6. Recheck legacy Block LMS assignments, focus paths, attempt limits, scores and acknowledgment flows in the complete app. Package v1 does not import or migrate these records. Use the documented existing backend limitations when planning future graded-module support.

The exact missing developer files are listed in `request-from-developer.md`; the full unresolved relative-import inventory is in `verification/source-import-audit.json`.
