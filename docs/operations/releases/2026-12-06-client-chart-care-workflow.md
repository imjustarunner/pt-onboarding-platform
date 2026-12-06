# Client chart care workflow — reconstructed release handoff

**Awaiting the separate release chat. Not deployed.**

Implementation branch: `codex/client-chart-care-workflow-20261206`.
Exact implementation commit: `dcd73df86d53e48701f67f48f4f3f9d1c9e2d20a`.
This SHA remains the source to integrate. This document adds no implementation changes.

## Provenance and correction

No standalone handoff file was included in the implementation commit or found in the searched project/temp handoff locations. The school/family implementation chat incorrectly implied that one existed. This document was reconstructed on December 6, 2026 from `git show` of the exact commit, its migration and test configuration files, retained original local test/build logs, and the separately recorded combined validation. It is not an original author receipt, and does not claim to recover undocumented actions or missing test results.

This supplement is published on `codex/school-family-replies-20261206` because that implementation chat discovered the omission. Its publication is documentation only. The coordinator can read or retain it without changing the four previously pinned implementation SHAs or rerunning code validation solely for this document. The active release checkout and original dirty main checkout were not edited.

## Implemented behavior at the pinned commit

- **Chart care evidence and summaries.** Provider-signed clinical service is recognized in first-service/last-completed/intake and chart attendance summaries even while a required supervisor signature is pending. This is a read model; it does not rewrite appointment attendance or sign/cosign records. Canceled/void/no-show, future, restricted/private, imported-source and excluded non-service records are filtered. Parent contact evidence uses recorded participation rather than narrative mentions. Enrollment receipt and signed intake evidence are presented separately; authored treatment-plan presence/review status no longer depends solely on an encounter-eligible plan.
- **Treatment-plan selection and provider context.** Chart review derives provider/date from the exact scoped appointment or clinical session. Authoring APIs retain ownership checks. Active/final chart plans are available as shared care context; a provider's explicit active assignment remains preferred. An explicit alternative selected for a note is evaluated as that note's plan without changing the provider's default. Existing date, renewal, approval and agency-policy checks still apply. This commit does not change production agency settings or unconditionally bypass treatment-plan approval requirements.
- **Plan history and ratings.** Publication evidence is retained when active plans become superseded; working drafts are not exposed as published family history. Guardian plan/progress views include appropriate published historical plans, goal/objective versions and signed rating history, with existing service/relationship scopes. Clinician, client self-report and each authorized guardian's observations stay distinct; other guardians' private series/comments are not exposed. Cosmetic text normalization preserves goal/objective continuity; substantive changes, gaps and different provider/service streams remain separate. Signed clinician target achievement updates objective/goal progress and queues the existing treatment-plan follow-up task; family ratings do not establish clinician achievement.
- **Communications organization and exports.** Client communications have distinct Overview, Secure messages, Email, SMS, School communications, Session comments, About this client, Staff notes/alerts and Delivery audit pages, with page-specific actions. Recipient/audience classification and backend page filters are shared. Exports and record-history views retain the requested communication scope; skipped deliveries remain audit evidence rather than apparent sent family messages. Real cancellation operation references are carried into journal metadata; older audit items without an operation reference are explicitly grouped by recorded minute rather than assigned an invented batch. Request/state handling prevents older async responses from replacing a newly selected client's page.
- **Recipient reminder choices.** Authorized staff can record a linked recipient's requested email preference, checking current client access, linked account, expected email and recipient eligibility. Enabling requires a recorded request; the saved preference is scoped to the agency and linked dependents. Imported SMS consent no longer inherently disables email: explicit email-off/SMS-only choices and later recipient preference changes are respected, while the older import default is corrected in the read model under the retained timestamp conditions. No bulk recipient/preference backfill is performed by this commit.
- **Record dates and historical diagnoses.** Internal/contact notes accept a validated event/record date separately from immutable creation/audit time. Contact-note billing uses the entered service date through the existing billing checks. Medical record rows display the diagnosis snapshot or diagnosis explicitly linked to that note, rather than substituting today's chart diagnosis into historical notes.
- **Chart and session navigation.** Chart headers, quick actions and record/messages hubs are reorganized; client to-do items are consolidated in a visible menu. An authorized provider/supervisor/administrator can review the actual provider's existing clinical session note/draft through a read endpoint. Review does not impersonate the provider, create a reviewer-owned draft or grant authorship. Restricted/private note protections remain. Signed/read-only clinical records render their actual service/participant/MSE context; the 90791 writer does not inherit an unrelated tool's skip-MSE default.
- **Backend image import graph.** The Dockerfile copies the newly shared pure frontend utilities `treatmentGoalIdentity.js` and `clientCommunicationPages.js` alongside the existing shared clinical utilities. Build the backend with the established repository-root context so those files exist in the runtime image.

## Migrations and deployment requirements

Run both migrations through their established runners, in their respective configured application/clinical databases, before updated code/workers run:

1. `database/migrations/1936_client_note_record_dates.sql`
   Adds nullable `client_notes.record_date DATE`. Existing creation/update timestamps are preserved; no historical record-date backfill occurs.
2. `database/clinical_migrations/048_treatment_plan_publication_history.sql`
   Adds `clinical_treatment_plans.was_active BOOLEAN NOT NULL DEFAULT FALSE` and sets it true for currently active/final/finalized plans. Later activation/supersession preserves publication evidence. Older superseded plans lacking the flag require recorded approval evidence before family-history inclusion; the migration does not label every old superseded draft as published.

The combined release also contains a distinct `1936_staff_meeting_invitations_and_finalization.sql`. Track migrations by full filename, not numeric prefix. The two 1936 files are different migrations.

These ALTER statements are intended for the migration runner's once-only ledger; do not blindly rerun them outside that process. Preserve record dates, publication evidence, signatures, rating history and audit records during any rollback. Coordinate any schema rollback separately from reverting application code.

No new environment variable, scheduled job or production account/identity provisioning was identified in this commit. Existing application/clinical database, encryption, permissions, email and worker configuration remain necessary. It reuses existing treatment-plan assignments/approval and communications storage introduced by prior migrations; it is not a bootstrap schema.

The separate release chat owns paired deployment and live verification for the established `ptonboard-dev/us-west3` targets, `onboarding-backend` and `onboarding-frontend`, using existing authorized Cloud/CI identities. No application impersonation, credential minting or production record corrections are authorized by this documentation supplement.

## Validation evidence, failures and skips

**Verified combined source:** The school/family implementation chat locally combined the exact supplied staff, NLU and client-chart commits with its own feature. That run reported:

- `backend/vitest.client-chart-care.config.js`: **346 passed, 14 skipped**, 25 files passed and 2 skipped; zero final failures.
- `frontend/vitest.client-chart-care.config.js`: **160 passed**, 27 files; zero final failures/skips.
- The combined application Vite production build passed. A later final combined build passed in 1m11s using an 8192 MiB Node heap after the default heap was exhausted. Existing chunk-size/mixed static-dynamic import warnings were nonfatal. The application build used a temporary tracked-asset overlay for sparse-checkout validation; auxiliary static-site closeBundle builds/public-file copying were excluded.

The combined validation source is retained locally at tag `codex/validated-school-family-handoffs-20261206`, commit `48ef99b6a3194f1d49ba1d93404cd1f964dd7c49`. This is a local checkpoint, not a release/deployed branch. The release chat must validate its actual integrated release commit, including any integration fixes it makes.

**The 14 skipped client-chart cases:** seven `clientChartCare.mysql.test.js` cases require `CHART_CARE_TEST_SOCKET`; seven `treatmentPlanApproval.mysql.test.js` cases require their explicit isolated-fixture opt-in (`PROVIDER_REFERRAL_TEST_SOCKET`, or the guarded disposable-MySQL mode). Those settings were absent in this chat's combined run. Neither suite is represented as passing, and migration 048 was not executed against a real clinical database in that run. Do not point these tests at production to remove the skips.

**Retained earlier local logs:**

| Log | Recorded result |
| --- | --- |
| `/private/tmp/pt-client-chart-care-backend-test.log` | 193 passed, 20 files |
| `/private/tmp/pt-client-chart-care-frontend-test.log` | 134 passed, 21 files |
| `/private/tmp/pt-client-chart-care-goal-final-test.log` | 36 passed, 2 files |
| `/private/tmp/pt-client-chart-care-timeline-test.log` | 10 passed using node:test, zero failures/skips |
| `/private/tmp/pt-client-chart-care-build.log` | Vite build passed in 1m24s |

These files were found and preserved. Their timestamps predate the 06:21 MST implementation commit and they do not embed its SHA. They are supporting historical evidence, not proof that every final commit change had a separate standalone full-suite run. Do not add overlapping suite counts together. No complete earlier failure history or original author handoff was recovered.

**Not performed for this documentation repair:** new test/build runs, backend Docker image build/runtime smoke test, browser sign-in, real email/SMS, cloud configuration or production data access, migrations, deployment, or live readiness checks. Earlier combined asset/fixture failures and the resolved build-heap failure are documented in the school/family handoff; they are not unresolved final test failures.

Reproduction commands, using existing project dependencies in an isolated checkout:

```sh
cd backend
node ../frontend/node_modules/vitest/vitest.mjs run --config vitest.client-chart-care.config.js
```

```sh
cd frontend
node node_modules/vitest/vitest.mjs run --config vitest.client-chart-care.config.js
```

## Integration overlaps and release checks

This commit touches `sessionNotification.service.js`, `appointmentScheduleNotice.service.js`, guardian/clinical progress, client communications, chart navigation, the schedule grid and the backend Docker shared import list. Preserve the combined behavior rather than resolving overlapping files by wholesale ours/theirs selection. The observed content conflict with the staff/school features was the reminder morning-window condition documented in the school/family handoff; that handoff includes the tested resolution and integration-only fixture patch. No additional unresolved text conflict was reported in that simulation. A clean merge alone does not establish correct behavior.

For signed-in readiness, verify with normal authorized accounts/test records:

- A provider-signed visit awaiting cosign appears as completed care in chart summaries without silently marking an unrelated appointment completed or granting authoring access to another provider's note.
- Two assigned providers retain their own plans/defaults; an explicit permitted alternative loads into a note and does not change the default. Pending supervision follows the existing agency policy and acknowledgment rules.
- Published old plans and objective/rating history remain visible to the correct family/service scope. Draft ratings, discarded plans, private records and another guardian's private observations stay excluded. A signed achieved objective produces its follow-up task.
- Communications filters, exports, guardian email/SMS actions, delivery audit and rapid client switching show the correct chart and audience.
- Explicit recipient email-off choices remain off, and staff enabling records the recipient's request.
- A historical record/contact date is preserved independently from creation time and reaches the existing billing review correctly; historical diagnosis labels remain snapshots of that record.
- The built backend image imports both new shared modules, and both databases have their required migration columns before readiness.

These are release verification requirements, not claims that live behavior has been checked. Historical production record corrections and account/configuration changes must use a separately authorized, attributed workflow. The missing handoff does not imply any additional unlisted implementation or completed production operation.
