# Frontend integration and review build

The implementation uses the supplied Vue 3/Vite architecture and the existing employee, guide, admin and quiz surfaces. It does not replace the surrounding onboarding application.

## Shared components and integration points

| File | Change |
| --- | --- |
| `frontend/src/components/training/TrainingLearningHome.vue` | Presentational dashboard with next action, filters, search, course statuses, progress and resources. Receives summaries; does not perform authorization or assign courses. |
| `frontend/src/views/MyLearningView.vue` | Maps existing Block LMS/focus/Guide discovery to the new dashboard. Guide launches go through the scoped catalog. Assigned focus paths retain the original detailed step controls. Resolved-agency changes clear stale cards and refetch. The onboarding package view remains available. |
| `frontend/src/components/training/DocumentLearningCatalog.vue` | Exposes a scoped launch interface and a player-only mode. Only known returned enrollments can be opened. Imported starts include the current course revision. |
| `frontend/src/components/training/GuideLessonDeck.vue` | Persistent chapter outline, complete source text, original reflection feedback, explicit progress saving, retry, completion, responsive layout and exact-place checkpoint support. |
| `frontend/src/utils/guideLessonSlides.js` | Extends the existing source paginator with validated chapter/block mappings. Supplemental facts never replace original policy. Required sections/questions cannot disappear through an incomplete presentation mapping. |
| `frontend/src/components/training/TrainingMediaBlock.vue` | Shared text, callout, image, video/captions/transcript, slides and decision activities. For standalone reviews, an optional injected resolver maps known raster assets; ordinary app URL behavior is unchanged. |
| `frontend/src/components/training/TrainingDecisionExplorer.vue` | Schema 1.1 optional practice case with response-specific feedback, compare-all text access, reset/focus behavior and source links. No score, attempt, required-response or completion writes. |
| `frontend/src/components/training/LearningSourceDialog.vue` | Sanitized source review in an accessible native modal dialog, with unique heading IDs. |
| `frontend/src/components/training/DocumentLearningPlayer.vue` | Keeps existing guide endpoints and paid/onboarding/practice semantics. Passes checkpoint support only when returned by the backend capability. |
| `frontend/src/components/training/StaffDocumentLearning.vue` | Includes imported course revision in assignment requests. Disables a new refresher while any assigned enrollment is in progress, matching server reuse of the existing pinned assignment across editions. |
| `frontend/src/components/admin/TrainingPackageImporter.vue` | Real validate/stage/review/publish UI. Server-driven policy review, exact hash checks, stale-source conflict handling, clear errors and agency-change request invalidation. |
| `frontend/src/views/admin/ModuleManager.vue` | Adds an import/review section within the existing authorized admin surface, using its current organization selection. Backend permissions remain authoritative. |
| `frontend/src/components/QuizForm.vue` | Improves existing scored assessment feedback, semantics, retained answers, retry and attempt-limit handling; preserves the original request and event contracts. |
| `frontend/src/utils/trainingContentNormalize.js` | Preserves learner answer order and score/attempt metadata. Learner display no longer depends on or emits answer keys. Editor-specific first-option behavior is retained to avoid changing legacy authoring semantics. |
| `frontend/src/styles/plotlineLearning.css` | Scoped official PlotLine tokens and fonts with readable dark-mode variants. It does not overwrite the organization shell theme. |
| `frontend/src/components/plotline/PlotlineBrand.vue` | Retains the official wordmark and adds an image role for its accessible name. |

All new interactive controls use buttons, native inputs, links or disclosures. No shared interaction requires dragging. Source dialogs support Escape and browser focus trapping. Imported source HTML is validated server-side and sanitized again when rendered.

## Course and progress behavior

Presentation IDs are not training or enrollment IDs. Source reading saves still reference the original source slug; reflection saves still reference the original question ID. Final answers retain the definition's original question order regardless of chapter order.

Progress counts required sections plus reflection responses, not navigation clicks. Optional source references and supplemental media do not silently add completion gates. The final Finish action is explicit. Completed enrollments open on their confirmation and can be reviewed without re-submitting answers.

Multi-page sections are marked reviewed only on their final page. A location checkpoint does not mark reading complete. Checkpoint writes are serialized; stale responses and queued writes from a previous enrollment are ignored. If a stored page no longer exists in the presentation, the player resumes the first unfinished source activity and says so. Without the checkpoint capability, existing server section/reflection resume remains available.

A save error keeps the current page or response selected. Retry repeats that action. A checkpoint failure is shown separately from reading/reflection saves; the interface does not claim that a failed exact-place sync erased already-saved progress.

## Branding and assets

The official Sora and Inter files, licenses, PlotLine logos, and supplied organization assets are restored under the canonical `frontend/public/assets/` paths. The dashboard's decorative photograph comes from the supplied official PlotLine production assets, whose provenance record is retained.

The isolated review shows ITSCO alongside PlotLine. In the application, the existing organization shell, `LearningLibraryHeader`, agency stores and route scoping remain in place. This change does not introduce a tenant-selection override or copy ITSCO policy into another company.

The original export deliberately omitted real staff portrait binaries. The new course player does not use those portraits. The standalone review fixture omits unused handbook-cover presentation metadata while preserving all source sections and source questions. The importable pilot package retains its full source metadata and preservation ledger.

## Build the downloadable review

From the supplied frontend directory, on a compatible Node runtime:

```bash
npm ci --ignore-scripts
npm run build:training-review
```

The `--ignore-scripts` option avoids the original postinstall invoking unrelated product builds absent from the export. The dedicated review builder intentionally uses its own Vite configuration, compiles the actual new/shared Vue components and aliases only the live API transport to a rejecting review stub. The review supplies explicit local adapters for demonstrations. The main application's `services/api` is not replaced.

Output: `frontend/review-output/PlotLine-Training-Review.html`. The already-built deliverable lives at the handoff root under `review/`.

The Review 2 HTML embeds five rendered brand/media/font assets and its compiled runtime, including the proposed editorial illustration. It opens with `file://`; it does not load Vue from a CDN. It needs JavaScript enabled. Clicking an external source reference or loading a future external video uses that external service, but the core included pilot makes no external requests.

The build can write to another absolute path by setting `PLOTLINE_REVIEW_OUTPUT`. The included build manifest records size and embedded asset identities. No live URL, access token or credential is embedded.

## Test commands

```bash
npm run test:training-guide
npm run test:training-quiz
npm run test:training-importer
npm run test:training-interactions
```

These isolated Vitest configurations avoid missing unrelated app dependencies. They run the actual components. API stubs reject unintended transport and tests explicitly supply contract-shaped responses.

The browser scripts in `verification/` accept the built HTML path as their first argument. Install Playwright/axe-core in a development test environment and set `CHROMIUM_PATH` if needed. `accessibility-review.mjs` accepts `PLOTLINE_AXE_PATH` for the local axe script. See `verification-summary.md` for results and limits.

## Merge and staging

Merge the included source changes into the complete current checkout. Do not replace a production repository with this subsystem export. The text patch is an aid to review; static assets and complete updated files are included separately.

Check existing organization navigation, onboarding tabs, focus locks and assignment detail pages in the complete app. Test both scoped routes and organization changes on unscoped `/my-learning`. Test current employee, pre-hire token, supervisor and administrator roles in two different agencies. Verify real time/payroll behavior without substituting the standalone review's synthetic adapter.

Run a full application build only in the complete checkout. The supplied normal `vite.config.js`, `App.vue`, stores, API client and backend imports have omitted dependencies listed in `inspection-and-gaps.md`.


## Review 2 media and navigation

A fresh enrollment with no saved required activity or checkpoint begins at the first authored presentation block, including optional practice. Opening an untouched chapter also begins at its first authored block. A valid checkpoint takes precedence; once required progress exists, an unavailable checkpoint falls back to the next unfinished required activity. This adds no completion gate.

`ReviewApp.vue` keeps Mandated Reporting and Crisis Response under separate local progress keys. Its introductory view is review-only; imported Crisis content renders in the actual shared deck, including its illustration block and decision activities. The reviewed image is `public/assets/plotline/learning/crisis-support-illustration-v1.png`. Copy it with the source integration before publishing the package. The build embeds a known-asset map so a JSON uploaded into the standalone importer can show that image without changing the staged original package or reviewed hash.
