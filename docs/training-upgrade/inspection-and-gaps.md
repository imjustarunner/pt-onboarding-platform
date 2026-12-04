# PlotLine training — implementation inspection and integration gaps

**Inspection baseline:** the supplied `PlotLine-Training-Development-Package.zip`, identified by its README as commit `acada9f7ba381cf349ccb6d32e118fcea92c5eed`, exported December 3, 2026. Findings below are about the supplied source, not a live production audit. Application paths are relative to `repo/` in the development handoff. Original documentation paths refer to the uploaded package.

## 1. What was supplied

The export contains the two existing employee training engines, their authoring and assignment interfaces, relevant SQL migrations, 20 source-controlled Guide Learning definitions, complete representative course exports, 21 journey screenshots, and official PlotLine and tenant branding.

The official PlotLine logos, Sora and Inter font files, color tokens, motifs, and brand components **are present**. ITSCO, Next Level Up, Inner Strength Institute, and Plot Twist Co identity assets are also present. No replacement branding is needed to review this design. The fonts include license files. The source-controlled assets are exported into top-level `branding/` and `media/`; the canonical `repo/frontend/public/` asset tree itself is absent. A review build must inline or restore those assets rather than rely on unreachable `/assets/...` URLs.

The training source is useful for implementation, but the ZIP is **a subsystem export, not a complete runnable application checkout**. A full live environment, production records, credentials, and binary uploaded videos were intentionally excluded. Some startup dependencies were also excluded even though the README describes standalone startup.

## 2. The existing architecture to preserve

| Concern | Block LMS | Guide Learning |
| --- | --- | --- |
| Main employee surface | `frontend/src/views/TrainingPlayerView.vue` | `frontend/src/components/training/DocumentLearningPlayer.vue` and `GuideLessonDeck.vue` |
| Shared discovery | `frontend/src/views/MyLearningView.vue` plus training focus and on-demand surfaces | `DocumentLearningCatalog.vue`, library, onboarding, and staff assignment surfaces |
| Identity | Numeric module and content IDs; assignments and focus steps | Stable document key, enrollment ID, document version ID, course revision |
| Content | Ordered `module_content` JSON blocks | Registered definition, source handbook sections, reviewed definition, and pinned enrollment snapshot |
| Authoring | Course Builder, templates, AI draft wizard, reusable blocks and question banks | Source definitions plus company guide drafts, publications, and training review |
| Assessment | First quiz block graded by server; attempts linked to module | Reading and reflection; no learner pass/fail gate |
| Progress | `user_progress`, focus progress, responses, acknowledgments, time logs | `company_document_learning`, attempts, read sections, active-time ledger |
| Existing version safety | Version counter is not an immutable content snapshot | Enrollment pins `definition_json` and a published version, or a beta book snapshot |

The pilot belongs to Guide Learning. It should not be imported as a new numbered Block LMS module or assigned again simply because its presentation changes. Existing module IDs, guide keys, assignments, course revisions, attempts, scores, and completion timestamps remain authoritative.

### Guide completion and resume facts verified in source

`backend/src/services/companyDocumentLearning.service.js` requires every `definition.requiredSections` slug to be marked read and validates a complete answer array through `gradeDocumentQuiz`. It records a final reflection and then completes the enrollment, regardless of correctness. `guideLearningDetail` strips the old `passingScore` field and returns `completionMode: 'reflection'`. A missed response must therefore produce useful feedback, not an invented failed training.

`startGuideLearning` snapshots the definition into the enrollment. Published books are resolved through that enrollment's `version_id`; beta books are saved in `definition_json.betaBook`. Existing learners must continue using those snapshots even if a newer course is published. The final submission accepts a stable `requestKey`; a repeated submission with the same key returns its prior result.

The current deck resumes at the first unfinished source section or unanswered scenario. It has no authoritative exact-screen cursor in the existing API. Saving a UI cursor can improve presentation, but must not be confused with completing a source section. Required reading should be saved only after its full material is presented and the learner explicitly continues.

### Existing assignments and paid-time behavior

Guide assignment rules vary with agency membership, role, status, onboarding requirements, and an employee's school-work preference. A paid assigned guide requires an authorized administrator or the employee's actual supervisor. Optional practice does not create a payroll claim. Onboarding uses the onboarding time ledger. The upgrade must keep these existing routes and rules; the downloadable review does not claim paid time.

Sources: `companyDocumentLearning.controller.js`, `companyDocumentLearning.service.js`, `documentTrainingContent.js`, `useGuideTrainingActivity.js`, and the provided migrations `1605` and `1606`.

## 3. Exact missing files and setup corrections

### Blocking a full app launch from this export

The static scan in `verification/source-import-audit.json` identifies **756 unresolved frontend relative import references to 442 distinct paths** and **602 unresolved backend references to 534 distinct paths** in the original export. Many belong to intentionally excluded unrelated features. The following smaller set explains why even training startup cannot run using the normal app entry points:

| Area | Missing paths or dependencies | Why needed |
| --- | --- | --- |
| Vite startup | `frontend/scripts/app-version-plugin.mjs`; `frontend/src/auricwell/website/render.mjs`; `frontend/src/michael/site.mjs`; `frontend/scripts/build-michael-site.mjs`; `frontend/src/sstc/website/render.mjs`; `frontend/src/sstc/website/routing.mjs`; `frontend/scripts/build-sstc-website.mjs` | Direct imports in the supplied `vite.config.js` prevent loading that config. |
| Normal frontend shell | `frontend/src/AppWorkspace.vue`; `frontend/src/components/assistants/AssistantAppShell.vue`; startup branding, public-domain, i18n, PWA and dark-mode utilities | `App.vue`, `main.js`, and the main router reference omitted components and helpers. |
| Real API client | Under `frontend/src/utils/`: `productDomains`, `fundthred`, `plotline`, `schoolCareBridge`, `apiBaseUrl`, `loginRedirect`, `rateLimitRetry`, `pageLoader`, `officeSite`, `publicAuthForm.js`, `sessionTimeoutBranding`, `schoolPortalShell.js`, `schoolOnboardingDemoContext.js`, and invitation/access helpers | The supplied API service cannot be bundled normally without these transitive imports. The isolated review uses a clearly separate transport. |
| Auth and agency stores | `adminApiCache`, `demoWindowSession`, `workingOrganization.js`, `helpers`, `googleAccountMemory`, `biometricAuth`, `presenceStatus`, `statusPromptBridge`, `activityTracker`, `orgLoginPath`, and `useReminderSnooze.js` | Existing stores import these utilities; they are not replaced with fabricated authentication. |
| Core backend models | `backend/src/models/User.model.js`, `Agency.model.js` | Required by training access checks, employee/tenant lookup, and multiple controllers. |
| Guide service dependencies | `backend/src/services/hireJobDefaults.service.js`, `documentAnalytics.service.js`, `hireJourney.service.js`; `backend/src/utils/hirePortalWorkflow.js` | Required by company learning context, onboarding, analytics, and time behavior. |
| Authorization dependencies | `backend/src/utils/capabilities.js`; `backend/src/services/workplaceDocumentLibrary.service.js`; product identity, passkeys, session security, dependent portal, staff access, and account security dependencies listed in the import inventory | Required to verify actual authority. These must come from the real checkout, not new permissive stubs. |
| Migration runner/base schema | `database/run-migrations.js`, the README-mentioned `database/migrations/000_schema_migrations.sql`, and dependent non-training tables/migrations | The supplied 22 training migrations do not bootstrap the whole application. |
| Canonical public assets | `frontend/public/assets/...` | Top-level branding/media copies are present and can be restored or embedded. |

The requested next developer input is a **complete compatible checkout at the supplied commit or current equivalent**, or the omitted training runtime dependency closure plus a sanitized development database schema and seed. Do not send secrets, real personnel records, or production database dumps. Existing application-managed configuration can stay outside the package.

### Runtime/dependency discrepancies

The README's framework-version table is not consistent with the actual manifests. The actual manifests control implementation:

| Item | Supplied manifest |
| --- | --- |
| Frontend Vue | `^3.5.26` |
| Frontend Vite | `^5.0.11` |
| Pinia | `^2.1.7` |
| Vue Router | `^4.2.5` |
| Vitest | `^4.0.18` |
| Frontend engine | `node >=18` (individual packages may require newer Node) |
| Backend engine | `node 22.x` |
| Backend validation | `express-validator`; no Zod dependency appears in the supplied backend manifest |

Do not replace the app's dependency versions with the README's version table during integration. The normal frontend `npm run build` also invokes omitted product-build scripts; an isolated training-review build is separate from that production build.

### API discrepancies in the supplied documents

| Documentation claim | Actual supplied code |
| --- | --- |
| `POST /api/progress/log-time` | `progress.routes.js` mounts `POST /time`; the effective route is `/api/progress/time`. |
| `PUT /api/modules/:id/content/bulk` | `CourseBuilderView.vue` saves individual block POST/PUT/DELETE requests. No bulk endpoint is supplied. |
| `POST /api/modules/:id/publish` | Builder calls `PUT /api/modules/:id` with `publishStatus: 'published'`, `isActive: true`, and `bumpVersion: true`. |
| Guide passing score described as 100% | Runtime completion is reading plus reflection, not a pass/fail assessment. |
| Captions/transcripts described as an available schema field | Existing `VideoPlayer.vue` has no caption-track/transcript implementation. No real captions/video binary was supplied. |

## 4. Preservation and security risks in the original code

These are code findings, not claims that an exploit occurred in production. They matter when extending the importer or claiming a fully validated release.

### Keep legacy Block LMS content out of automatic in-place package replacement

`ModuleContent.model.js` edits live content rows directly. Course Builder saves blocks individually; publishing bumps a module counter but does not freeze an edition. `QuizAttempt.model.js` binds scores to `module_id`, not an immutable assessment revision. `trainingCompletion.middleware.js` accepts any historical passing score for that module's current threshold. Replacing a quiz in place can therefore mix old scores with new requirements.

A full legacy content-version migration needs a separate design and staging test. The pilot upgrade must not delete/recreate live modules, reset assignments, delete attempts, or reinterpret old scores. Importing new Guide packages through snapshot-aware registration avoids using destructive resets as an update strategy.

### Legacy graded assessment gaps

The original standard authenticated completion route enforces only the first quiz block. Required knowledge checks and acknowledgments are gated mainly by the client; pre-hire completion has stronger checks. Multiple quizzes should not be advertised as supported by a legacy module without a server upgrade.

The original `normalizeQuizDataForLearner` called the editor normalizer, placing the correct option first and dropping metadata such as `maxAttempts` and explanations. The supplied `getModuleContent` returns answer keys in its payload. The frontend correction in this handoff fixes learner order and metadata handling and does not need answer keys, but it does **not** remove answer keys from the backend transport; that needs a coordinated server/client change.

`quiz.controller.js` does not require `answers.length` to equal the question count. Its true/false scorer treats an absent or unrecognized answer as false. The routes only validate that the submitted value is an array and check values that are present. This should be hardened server-side before introducing new graded packages. Attempt-count checking and attempt insertion are not serialized in the original controller, and there is no submission idempotency key. The UI prevents duplicate clicks while a request is pending; that alone cannot make retries after an uncertain network response idempotent.

`QuizBuilder.vue` intentionally treats its first authored option as correct in its save and question-bank export functions. The editor normalizer keeps that existing convention to prevent accidental changes to editor behavior. Learner playback now normalizes independently and preserves authored order.

### Other compatibility issues to retain in the rollout checklist

- `TrainingPlayerView.vue` obtains focus outline rows from `/steps`, although lock information lives on `/path`. Server locking remains authoritative.
- A focus-certificate download call refers to `/certificates/training-focus/:id`, which has no route in the supplied `certificate.routes.js`. The focus dashboard also refers to a missing handler. Generated certificate storage is local to the container.
- The original standard-module notes and knowledge-check browser storage keys are scoped by module, not user and tenant. They must not become authoritative progress or cross-user fallback data in a new importer.
- Original Guide lesson `lessonPresentation.facts` replace the full source text when supplied. The rebuilt pilot must render approved source wording in full and keep explanatory additions separate.
- `trainingMatchesEdition` trusts the hashes present in a definition; an empty hash map passes its `.every` check. A new importer must require a hash for every required/source section and validate against the actual book, rather than accept an author-provided empty map.
- `getModuleContent` has a fallback that returns all form pages if role filtering removes every page. Do not reuse this as package permission enforcement.
- Some generic auth helpers intentionally allow broader admin access or fail open on old pre-hire lookup errors. New import/publish routes must use current identity, tenant membership, and the existing document-management authority check explicitly; a client `agencyId` is never authorization.

## 5. Targeted frontend changes independently verified

`QuizForm.vue` retains the existing module ID, request payload, portal injection, and `quiz-completed` event. It adds accessible fieldsets/legends, visible submission errors with focus, retained answers on a failed call, server-result-driven feedback, accurate retry limits, duplicate-submit prevention, rich-feedback sanitization, and an optional injected transport/result for isolated review. A delayed response from an earlier module cannot overwrite a newly opened module.

`trainingContentNormalize.js` preserves authored learner option order, minimum-score values including zero and null, `maxAttempts`, and explanations. The learner-normalized object omits `correctAnswer`; it does not regrade results. The legacy editor convention is deliberately preserved and documented.

**Verification run:** `node node_modules/vitest/vitest.mjs run --config vitest.quiz-review.config.js` from `repo/frontend`.

**Focused assessment result:** 21 tests passed (13 component behavior tests and 8 normalization tests). Tests exercise actual Vue components with the supplied API response contracts and a deterministic transport. They cover accessible structure, string answer submission, feedback, retained answers/retry, duplicate clicks, missing answers, final attempt lockout, server refusal, retake/read-only behavior, sanitization, pre-hire transport compatibility, stale response isolation, and randomized option behavior. This is not evidence that the omitted full app, auth stack, production database, or live payroll integration was exercised.

## 6. Integration acceptance checks still required in the complete app

1. Run existing app suites and both desktop/mobile training journeys using the real route guards, API client, and database.
2. Seed at least two agencies and separate employee, supervisor, support, admin, inactive, and pre-hire identities. Verify tenant denial and unavailable/draft content boundaries; include same IDs across browser sessions to expose storage leakage.
3. Start the old pilot edition, read sections and answer scenarios, publish a new edition, then resume the old enrollment. Verify the old content, response IDs, completion, time ledger, and assignment remain intact.
4. Exercise failed reading saves, lost final-completion responses with the same request key, repeated starts, stale review revisions, concurrent publication, and back navigation. Only confirmed saves should change completion state.
5. Use actual approved grading rules for a separate graded course. Verify exact answer validation, exhausted attempts, acknowledgment enforcement, and server-only completion before supporting graded imports.
6. Verify assigned/onboarding/practice time behavior and payroll submission against sanitized fixtures. No preview action should produce a real payroll claim.
7. Inspect screen-reader reading order, 200% zoom, keyboard focus, mobile reflow, reduced-motion behavior, contrast, and caption/transcript controls with real media.
8. Confirm route-specific tenant branding against the real `BrandingProvider` so the previous agency selection cannot override the current organization's identity.

## 7. Information to obtain without blocking design review

For this pilot, the supplied required source text and reflection rules are sufficient for faithful repackaging. The policy owner still needs to identify which exported draft/beta material is currently approved and confirm any proposed supplemental explanations before production publication.

For full connected verification, obtain the compatible runtime files/dependency closure and a safe development environment described above. For video lessons, obtain the actual video or approved host URL, its permission/access model, captions (such as WebVTT), transcript, title/credits, and any required watching/completion rule. Do not invent a completed video or a mandatory watch threshold.

For the next training, the reusable brief should collect purpose/audience, approved source wording, intended employee actions, realistic scenarios, resources/media, target duration, assessment/acknowledgment rules, source owner, and update/assignment expectations. Unknown policy decisions stay flagged as decisions instead of being filled in as facts.


## 8. Importer follow-up verification

A further **12 tests passed** for the actual admin importer, using the real pilot and package validator with a simulated JSON HTTP transport. They verify exact-hash staging/publication, temporary preview behavior, server policy-review requirements, stale-source rejection, denied-operation recovery, and state isolation during agency switches. Run `node node_modules/vitest/vitest.mjs run --config vitest.importer-review.config.js` from `repo/frontend`; see `verification/importer-review-results.json`. These are separate from the 21 focused assessment tests and from the UI/backend owners' other suites. The isolated importer tests stub the preview child, which is exercised separately in the full review.
