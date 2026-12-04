# Independent implementation review

This review covers the added package contract, import service/controller, Guide Learning integration, and the focused legacy quiz UI correction. It is a source review plus isolated component/contract execution, not a claim of production deployment or full-database validation.

## Addressed during review

1. **Source edits racing publication.** The import service originally serialized package writers using the agency row but did not share the source editor's lock. `checkedContext(..., { lockSource: true })` now locks `company_reference_documents` before reading the baseline during stage/publication. Existing source publication/review uses that same row. A staging integration test should still confirm transaction isolation and gap-lock behavior on the real MySQL configuration.
2. **Imported additions claiming approval.** Supplementary blocks now require `provenance: 'proposed'`. An uploaded package cannot declare a new explanation approved. The app records an authenticated review separately.
3. **Internal definition-field injection.** The package validator now whitelists Guide definition and question fields rather than carrying arbitrary snapshot/internal fields forward. It validates legacy presentation image URLs and alternatives. `learnerDefinition` removes the internal `packageBook` snapshot from the response definition, while the public book remains available through its normal field.
4. **Source integrity.** All required and question-linked section hashes must be present and match the supplied HTML. A package marked source-preserved must match baseline source wording, titles/order, required reading, questions, choices, keys, and explanations. An intentional policy/content change must be marked proposed and explicitly reviewed.
5. **Frontend assessment behavior.** Learner normalization is now separate from the editor's first-option convention. The actual `QuizForm.vue` supports error/retry without clearing answers, keeps the backend as score authority, enforces the supplied retry limits, sanitizes rich feedback, uses accessible controls, and ignores responses from a previous module after navigation.

## Preservation decisions checked

- Package publication does not rewrite existing enrollment rows, assignments, attempts, completions, or payroll records.
- New starts pin the imported package definition and book; previously started learners continue their assigned snapshots.
- Active assigned enrollments are reused rather than replaced when another edition is published.
- Guide completion remains reading plus reflection. The importer rejects graded Block LMS packages, acknowledgment requirements, and in-progress migration modes it does not implement.
- Draft imports are tenant-scoped and unpublished. Publication requires the reviewed hash and explicit review acceptance. New/revised source also requires policy review acceptance.
- Controller access resolves the current database user, rejects inactive/archived/terminated users, and delegates management permission to the existing document-management check. Package-supplied tenant data cannot grant access.
- HTML is restricted to a small non-executable set. Supplemental plain text is rendered as text; media uses referenced URLs rather than uploaded executable code. No import step fetches external URLs.
- The rebuilt deck renders full source HTML. Supplemental facts do not replace the required policy text.

## Verification performed by this review owner

The focused Vue/component suite passed **21 tests**: 13 actual assessment component behavior cases and 8 normalization cases. Results are saved in `verification/quiz-review-results.json`. This review also independently executed the 10-test package contract suite successfully before the final additional hardening tests were added by the backend owner. Use the handoff's consolidated verification report for the final combined test total; do not sum reruns as additional tests.

## Remaining boundaries

The exported full app cannot boot as supplied because core auth, store/API, shell, and migration dependencies are missing. The exact list and corrected setup/API details are in `inspection-and-gaps.md`. Tests using dependency doubles can prove route and service decisions against their contracts; they cannot establish the behavior of omitted authorization helpers or the real database.

Existing Block LMS backend defects are documented separately and are not silently presented as fixed by the new Guide importer: historical quiz scores are not edition-bound, only the first quiz block is graded, standard completion does not verify every acknowledgment/knowledge check, answer keys remain in legacy content responses, incomplete true/false submissions need server validation, and attempt submission is not idempotent. New graded package support should wait for that coordinated backend work.

The frontend checkpoint race identified during review is addressed: GuideLessonDeck now serializes checkpoint writes and invalidates queued/returning results when the enrollment changes or the component unmounts. The UI owner added rapid-navigation and enrollment-change tests. Existing required-reading and reflection writes remain separate from cursor checkpoints.


## Follow-up: actual importer and official source updates

The actual `TrainingPackageImporter.vue` was exercised with the supplied real pilot and the actual package validator through a simulated JSON HTTP boundary. **All 12 importer tests passed.** The report is `verification/importer-review-results.json`; run `node node_modules/vitest/vitest.mjs run --config vitest.importer-review.config.js` from `repo/frontend`. The preview child is stubbed in these flow tests; the full deck is covered separately by the UI/browser verification.

The tested flow is upload → strict validation → stage → reload the staged server package → compare the exact content hash → open a temporary preview → accept review → publish that exact hash. The tests also cover denied stage/publication calls, preserved reviewed drafts after a denial, invalid JSON/source hashes, stale-source conflicts, agency switches during file reading/validation/staging/publication, and policy approval requirements returned by the server.

Three importer findings were corrected before the passing run: policy review now follows `impact.requiresPolicyReview` rather than trusting the file's own source label; delayed file reads cannot attach to a newly selected agency; and a reported source conflict blocks publication. Preview interactions do not call employee progress, time, or completion endpoints.

The backend source/package layering was reviewed again after its update. Registered official guides retain their existing source-review workspace. A published package no longer masks later official source/question changes: new training starts wait for an updated package when the underlying source differs. Fresh read-only reference requests return the current official book with `packageUpdatePending: true`, while existing enrollment detail still resolves its pinned old edition. The backend owner reported its final 27-test service/contract/controller suite passing, including the checkpoint HTTP boundary cases below, with real database/auth execution still an integration gate.

## Final HTTP contract review

Two frontend/backend mismatches were corrected before packaging:

- The player sends `agencyId` alongside `slideId` and `expectedCourseRevision`, while the strict checkpoint contract accepts only the latter two fields. Both authenticated and pre-hire controllers now remove only the HTTP `agencyId` envelope after resolving authorized scope. Unknown fields still fail strict validation; the portal token remains authoritative for agency and user. Two actual-controller boundary tests cover these requests, bringing the backend suite to 27 passing tests.
- The staff assignment UI compared an enrollment's `course_revision`, which the catalog does not return, to decide whether an imported course could be assigned again. It now disables the refresher action whenever an assigned enrollment is `in_progress`, independently of edition. This matches the server's existing open-assignment reuse rule and does not modify assignments or history.

The other inspected importer and Guide Learning request/response shapes align. The final README, frontend/backend integration notes and developer-request document accurately identify the additive migration, feature flag, pinned-record preservation and remaining complete-application integration gates.

## Review 2 follow-up

The earlier findings above remain a historical record of Review 1. Review 2 adds an optional decision component and a source-preserved Crisis package. Separate content, contract and shared-component review owners checked the changes.

- All 20 Crisis section objects, their exact HTML hashes, original metadata/definition, 11 required readings and eight reflection questions are unchanged. Eight fidelity checks pass. New chapters, objectives, the 35-minute estimate, orientation slides, four decision explorations and the illustration remain explicitly proposed.
- Schema 1.1 accepts the new optional interaction. Schema 1.0 remains byte-for-byte unchanged and supported. The backend suite now passes 34 tests, including strict activity fields, source links and a service check that optional decisions add no completion gate.
- Fourteen shared-interaction tests and 30 final Crisis browser checks pass. They cover keyboard/focus behavior, text alternatives, source links, independent course resume, full completion while optional decisions are skipped, and package preview of the embedded illustration. The 31-test Guide/media suite also covers fresh optional openings and the review-only image resolver.
- A desktop review-menu overlap was found and fixed by reserving the review utility bar at every width. The final desktop/mobile screenshots were visually inspected. Ten new axe states report zero violations; desktop introductory image-caption contrast remains an automated incomplete check. These results supplement the existing 12-state scan, not accessibility certification.

The review-only media resolver permits trusted raster data from the embedded asset map; ordinary application media uses the unchanged approved URL behavior. The importer preview resolves the original asset reference without changing the staged package or reviewed hash. New application deployments must copy that asset before course publication.

The final combined counts and reproducible commands are in `verification-summary.md`. The missing full-application dependencies and real-authentication/MySQL/time-accounting staging gates remain unchanged.
