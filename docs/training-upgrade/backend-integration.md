# Backend integration and rollout

This handoff extends the existing **Guide Learning** implementation. It keeps `company_document_learning`, its enrollment IDs, required-reading saves, reflection submissions, completion records, active-time accounting and assignment permissions. It does not migrate the separate Block LMS into a new system.

The development ZIP is a subsystem export, not a runnable full application. These changes are designed to merge into the source application at commit `acada9f7ba381cf349ccb6d32e118fcea92c5eed`, followed by the staging checks below. No live database or production account has been modified by this handoff.

## Added files

| File | Responsibility |
| --- | --- |
| `backend/src/training-packages/contract.js` | Strict package validation, safe source HTML/URL rules, content identity comparisons, version checks and checkpoint validation. No new npm dependency. |
| `backend/src/training-packages/schema.json` and `schema.v1.1.json` | Version-selected structural contracts. The original 1.0 schema is unchanged; 1.1 adds optional decision exploration. Runtime checks add cross-reference and contextual validation. |
| `backend/src/training-packages/validate-cli.js` | Local validation before uploading a package. |
| `backend/src/services/trainingPackageRegistry.service.js` | Reads the active agency-scoped package release and adapts it to the existing Guide Learning course shape. |
| `backend/src/services/trainingPackage.service.js` | Validation, durable draft staging, review preview, exact-hash publication, release identity and source-concurrency checks. |
| `backend/src/controllers/trainingPackage.controller.js` | Resolves the current user record and delegates to the application's existing company document management permission check. |
| `database/migrations/1607_training_package_registry_and_checkpoints.sql` | Three additive tables. Renumber against the complete repository if 1607 is already used. |
| `backend/src/training-packages/__tests__/` | Native Node tests for the validator, real service source under dependency stubs and controller permission delegation. |

Existing files modified: `companyDocumentLearning.service.js`, `documentTrainingContent.js`, `companyDocumentLearning.controller.js`, `providerUpdate.routes.js`, `prehirePortal.routes.js`, and `backend/package.json`.

## Installation sequence

1. Merge the changed source files into the complete PTOnboardingApp checkout. Resolve current-branch changes instead of replacing unrelated source files wholesale.
2. Verify that the complete application's `authenticate` middleware, `User` model, `assertReferenceAccess`, `assertDocumentLibraryAccess`, database pool and error handler are present. They were not fully included in the export. This handoff reuses them; it does not substitute weaker permissions.
3. Allocate an unused migration number and apply the additive SQL through the actual repository migration runner. The source export does not include that runner or the full schema. The SQL requires MySQL 8 and the existing `company_document_learning` table.
4. Keep `TRAINING_PACKAGE_IMPORT_ENABLED` unset during the migration. This leaves legacy guide discovery unchanged and avoids querying the new tables.
5. After the migration, enable `TRAINING_PACKAGE_IMPORT_ENABLED=true` in staging. This enables the import registry and durable slide checkpoints. Guide detail reports `capabilities.resumeCheckpoint`; the UI checks that capability before saving a checkpoint.
6. Ensure the existing Express JSON parser permits at least a 2 MB package plus the request envelope. The validator rejects a serialized package over 2,000,000 UTF-8 bytes. This handoff does not change a global server parser because the complete server bootstrap was omitted.
7. Run the tests and the staging matrix below. Import the pilot as a draft, inspect the actual review, and publish only the reviewed package.
8. Deploy the reviewed change using the application's normal deployment process. Do not reset assignments or rewrite old enrollment JSON to activate the visual update.

### Additive schema behavior

`training_package_releases` stores immutable package JSON and hashes, source-baseline hashes, creator/reviewer IDs and publication review records. The same agency, training key and package version cannot hold different content. A changed draft needs a new package version.

`training_package_registry` selects one published release per agency/training key. It also prevents a package identity from being reused for a different training key in the same agency. Older release rows remain available for audit.

`company_document_learning_checkpoints` stores the current slide identity and assigned course revision. It has a foreign key to the existing enrollment and does not replace required-reading progress or question responses.

The migration contains no `UPDATE`, `DELETE`, renumbering, reset or backfill of existing training records. The export's source version ID is informational. Imported courses use a stored package snapshot with a synthetic document version of `0`; the immutable `packageRef.packageHash`/`course_revision` identify the actual edition. The export's version `1` is never treated as an ID in the receiving database.

## Administrative APIs

All endpoints below are under `/api/provider-update/document-learning/packages`. Pass `agencyId` in the existing query/body convention. They require authenticated, currently active, non-archived, non-terminated users with the existing company document **management** permission. A stale JWT role, arbitrary `agencyId`, or tenant name inside a package does not confer authority.

| Method and path | Body | Result |
| --- | --- | --- |
| `GET /` | None | Latest 100 releases for this agency, with identity, status, hash and timestamps. |
| `POST /validate` | `{ "package": { ... } }` | Structure/source/scope checks; package hash, summary, warnings and current learner impact. No write. |
| `POST /drafts` | `{ "package": { ... } }` | Stores the immutable draft and current source baseline. Returns numeric `id`, hash, summary and impact. Same-content retries reuse the draft. |
| `GET /drafts/:draftId` | None | Exact package, summary, source warnings, conflict information and learner-safe `previewLesson` for the shared player. This is a management-only read. |
| `POST /drafts/:draftId/publish` | `{ "expectedPackageHash": "...", "reviewAccepted": true, "policyReviewAccepted": true }` | Publishes the reviewed hash. `policyReviewAccepted` is required for new/proposed source material. The publication records the reviewer and review decisions. |

`previewLesson` does not include correct answer keys in its learner definition. The management response also includes the original full package so an authorized reviewer can inspect the answer key. A preview adapter can reveal feedback from that reviewed package without saving an employee response, completion or payroll claim.

Error semantics:

- `400`: invalid package, unsupported interaction/completion rule, incomplete review, unsafe content or wrong checkpoint.
- `403`: tenant mismatch or current permission denied.
- `404`: draft/enrollment not found within the authorized company/user scope.
- `409`: duplicate identity/version, stale reviewed hash, changed source baseline, unsupported source change or closed enrollment.
- `503`: package/checkpoint capability is not enabled.

The service locks the agency row for package mutations, and locks the same `company_reference_documents` row used by the source editor before comparing the baseline. Import transactions explicitly use MySQL `REPEATABLE READ`, including the missing-row gap when a source has not yet been published. A draft cannot publish against a source that changed after staging. Staging and publication themselves do not assign a course to anyone.

## Starting and resuming courses

The existing start and assignment APIs continue to be used. For an imported course, send `expectedCourseRevision: course.courseRevision` in addition to the existing `expectedVersionId` and request key. The version number `0` alone cannot distinguish two imported packages, so the revision check prevents starting a stale catalog edition.

Guide detail adds:

```json
{
  "courseRevision": "assigned-edition-hash",
  "resumeCheckpoint": { "slideId": "documentation:1", "updatedAt": "..." },
  "capabilities": { "resumeCheckpoint": true, "trainingPackages": true }
}
```

`PUT /api/provider-update/document-learning/enrollments/:id/checkpoint` saves:

```json
{
  "agencyId": 123,
  "slideId": "documentation:1",
  "expectedCourseRevision": "assigned-edition-hash"
}
```

The equivalent pre-hire route is `PUT /api/prehire-portal/:token/document-learning/enrollments/:id/checkpoint`. The portal token continues to determine agency/user identity. The request body cannot choose another learner.

Accepted locations are a known source slug and page number, an existing question ID, `block:<existing-block-id>`, or `finish`. Page indexes are bounded to 0–999; the client verifies that the exact slide exists and otherwise falls back to the first unfinished activity. Checkpoint writes have the same enrollment ownership and open-account checks as reading/reflection saves. A completed enrollment rejects new checkpoints. Saving a location never marks a section read, answers a question or completes a training.

If checkpoint support is disabled, the player resumes using existing server reading/reflection progress. It does not claim exact page-level persistence. The updated player serializes checkpoint writes and displays failures with retry so a failed save is not reported as saved.

## Publication and source changes

### Existing official company guides

The pilot keeps `documentKey: mandated-reporting-sop`, ITSCO scope, all 13 source sections, 12 required section identities and all 10 source questions. The new presentation groups those into chapters; it does not create a replacement training ID or a new pass/fail requirement.

A package targeting a source-controlled company guide must exactly match its current source sections, required reading, question IDs/options, correct answers and feedback. A package cannot rewrite approved policy through a presentation import. Policy and question changes must first go through the existing company document publication/training-review workflow. Then create a higher package version from that current approved source.

An active package does not mask later official source updates. Runtime resolution compares it with the underlying official source. If the policy or question set changes, the course becomes `needs_review` for **new starts** until an updated package is reviewed. Existing enrolled learners continue the immutable edition they were assigned.

### Package-created courses

A new training becomes an available course after publication, without becoming required onboarding automatically. It can be started as optional practice or assigned using existing authorized assignment APIs. The import does not change `requiredTrainingKeys` or hire packet configuration.

A new version keeps the same document key/package identity and increments `packageVersion`. For package-created courses, proposed source revisions may be staged with `source.approvalStatus: proposed`, then require explicit policy/content review on publication. Existing learner snapshots stay unchanged.

### In-progress and completed learners

The only v1 impact policy is `preserve_pinned`. Old enrollment `definition_json`, `packageBook`/`betaBook`, original document edition, reading saves, reflection records, final attempts and completion dates remain untouched. A current assignment resumes its original edition; a new version is not applied mid-course. The assignment service reuses an existing active paid assignment for that guide rather than duplicating it at publication time.

After the existing assignment is complete, an administrator may create a new explicit refresher assignment using a new request key. That produces a separate enrollment and retains the previous completion. In-place migration, forced reassignment and bulk renewal are unsupported and rejected by the package contract. If the organization needs a policy update to apply to current learners immediately, that is a separate, reviewable assignment/migration feature; this handoff does not infer approval for it.

## Verification performed

Run from `repo/backend`:

```bash
npm run test:training-packages
npm run validate:training-package -- src/training-packages/__fixtures__/pilot.json
```

The test command uses built-in Node test/VM modules; no npm installation is required for these tests. It ran on Node 24.22.3 in the review environment. The supplied backend manifest declares Node 22.x; run the same suite on the deployment's Node 22 runtime during integration. VM module tests use Node's experimental VM flag and dependency stubs because the full application dependencies/auth/database were not supplied.

**34 tests passed** for Review 2: strict schema and cross-reference checks; exact source preservation; unsafe HTML/URL rejection; unknown interaction and scored-assessment rejection; tenant/version/package identity conflicts; exact-source and package-created revision rules; reading/reflection/completion gates; no score-based gate for reflection; replay idempotency; completed-history protection; checkpoint revision/ownership/open-account checks; authenticated/pre-hire HTTP checkpoint envelope handling; learner-safe answer stripping; current official source drift detection; immutable draft staging; exact-hash review publication; new-source policy review; organization-scoped draft access; source baseline conflicts; current-role management authorization; inactive/archived/terminated user denial. Seven added checks cover 1.0 compatibility, version-selected schemas, 1.1-only activity validation, bounded source-linked choices, optional activity semantics and location-only resume. An actual Guide service test completes the original required content without submitting any decision-explorer response. Python jsonschema also validated the original pilot/example and the real Crisis 1.1 package; see `verification/schema-v1.1-results.json`.

### Schema 1.1 rollout

The existing endpoints accept both declared package versions through the shared runtime validator. Keep `schema.json` for 1.0 authoring tools and use `schema.v1.1.json` for 1.1. The CLI reports its selected structural schema. Only 1.1 accepts `decision_explorer`; declared 1.0 packages retain their original vocabulary. Deploy the new validator with the shared `TrainingDecisionExplorer` renderer before importing 1.1 content.

The new practice activity has no save/score/attempt endpoint and introduces no database columns or additional migration. Its current slide can use the existing revision-bound `block:<id>` checkpoint. Existing source sections and reflection questions remain the complete server-side completion requirements. Published package hashes include all activity copy, so a later activity edit still requires a new reviewed package version. Existing enrollment snapshots retain their original presentation and progress.

These tests execute the real changed services/controllers with narrow database/auth dependency stubs. They are not a live MySQL transaction, migration, end-to-end JWT/portal authentication or deployment test.

## Required staging checks

Use synthetic users in at least two agencies:

1. Apply the migration on a copy of the compatible schema, confirm the full application boots with the flag off, then enable it.
2. Verify actual management permission for an administrator, a standard employee, a supervisor, an unrelated-agency administrator and a terminated/archived user. Confirm no import/publish operation is reachable through a pre-hire token.
3. Stage the pilot without publishing. Confirm employee discovery is unchanged and the draft can be reviewed only by authorized managers.
4. Publish the exact reviewed hash. Confirm no existing enrollment, attempt, acknowledgment, certificate or time record changes. Start a new synthetic enrollment and verify its immutable package snapshot.
5. Save a section, reflection and mid-section location. Reload in another tab/browser and verify server resume; simulate a failed checkpoint/reading save and confirm clear retry behavior.
6. Complete the reflection training with valid responses, including choices other than the suggested response. It should complete without a score requirement, preserving the existing semantics. Retry the final request and verify one final attempt.
7. Publish a higher presentation version while another learner is in progress. Confirm that learner remains on the original snapshot, while a new learner receives the new revision. Existing completed learners retain the original completion.
8. Publish/review an official source change during an import draft. Confirm stale publication returns 409. Confirm an already-active package whose official source changed blocks new starts as `needs_review` and still serves existing pinned enrollments.
9. Test real concurrent stage/publish and source-publication requests against MySQL, not the dependency-stub test harness. Confirm unique-key enforcement and rollback behavior.
10. Verify pre-hire onboarding requirements, assignment access, active-time/payroll accounting and existing Block LMS routes remain unchanged in the full app.

## Rollback and limits

Do not drop the additive tables or delete new enrollment snapshots to roll back UI styling. Keep backend support for already-started package enrollments. Disabling the feature stops package discovery/import/checkpoint capability; server-owned package snapshots remain readable by direct enrollment route, but custom imported courses may no longer appear in the catalog. Prefer reverting only the UI or disabling access to the import screen while active package learners exist.

This importer supports Guide Learning's reflection semantics. It explicitly rejects Block LMS graded courses, SCORM/xAPI payloads, drag-only interactions, new acknowledgment/signature requirements and in-place learner migration. The existing Block LMS continues to handle its authored quizzes/acknowledgments, with its separately documented legacy gating/version concerns. Global reference Library registration, automatic renewal, media upload and an importer for graded Block LMS courses are not implemented by this v1 package path.
