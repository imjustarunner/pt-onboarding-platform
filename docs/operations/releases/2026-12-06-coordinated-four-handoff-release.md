# Coordinated December 6 release

Production baseline: `27f06c83a3d62237a0bdf9cb5b642c284029271a`.
Release branch: `codex/coordinated-four-handoff-release-20261206`.
Target: paired `onboarding-backend` / `onboarding-frontend`, `ptonboard-dev/us-west3`.
Authority: owner-designated coordinator under AGENTS.md standing release authorization.

Pinned implementations integrated once:

- NLU parent retest: `ddbf9fc06542fd5a31cb346df14fa2df681beead`.
- Staff/support/meetings: `f84de88206af93b16fa92b33f94e3630ccf1eec9` (includes `61342bb8a5c58ee7a9c16e612ebdcb427e8608e1`).
- Client chart care: `dcd73df86d53e48701f67f48f4f3f9d1c9e2d20a`.
- School/family replies: `9de74047b90d828b84c898bd400785d43b2d6441`.

The documentation-only client supplement at `ba069c8396a8146b9a89ae435abc046901ed8947` was read separately; implementation pins were not changed. Production feature code matches the supplied validated checkpoint `48ef99b6a3194f1d49ba1d93404cd1f964dd7c49`. The shared reminder condition retains both guardian overrides and appointment-custom exceptions. Apply the supplied combined reminder fixture correction, retain the combined affiliated-recipient regression, and update legacy tests to the new delivery boundary, Messages Reply-To policy, current plan-block wording, and order-independent history display.

## Validation and original failures

Local combined validation: 1,952 backend and 661 frontend tests pass, including 41 MySQL cases across eight files and one synthetic Chrome route case. The original optional-browser assertion expected the old two-argument submission signature; its report is preserved and the corrected file passes. Nine native migration checks pass on isolated MySQL 8.0.44, including exact full-name ledger entries for both distinct 1936 files, original note timestamps, clinical publication flags, read-only verification, zero-write repeats, source-hash rejection, and partial-DDL rejection.

Direct-consumer compatibility was also checked: 142 backend files and 56 frontend files. The following seven assertion failures were reproduced by loading the exact production-baseline Git sources and tests; only these exact test names are excluded in the new compatibility configs. Their other file tests remain enabled:

- Backend: `room-wide transcript opt-in acknowledges live captions after atomic saving without an AI summary dependency`.
- Frontend: `Support navigation permissions denies administrative settings at /admin/users/1433` and the `/auricwell-qa-demo/admin/users/1433` equivalent.
- Frontend: `collapses the header while preserving client identity and navigation state`.
- Frontend: `keeps closure actions at the bottom with the correct admin permissions`, and the support/provider equivalents.

One existing `claimMdReviewSnapshot` native fixture remains explicitly environment-gated in compatibility validation. The separate Node TAP `appointmentReplyTextPreferences.mysql.test.js` is not run by Vitest and is not counted as passing. Original failing reports, baseline comparisons, corrected targeted reruns and hashes remain in `artifacts/four-handoff-release-20261206/`. No failed hosted CI result is relabeled or replaced.

## Migration and deployment gate

The backend deployment runs an execution-only private-job schema gate after all exact-main validators pass and immediately before new backend workers start. It applies only these pinned source files:

1. `1936_staff_meeting_invitations_and_finalization.sql`.
2. `1937_meeting_notification_attempts.sql`.
3. `1936_client_note_record_dates.sql`.
4. Clinical `048_treatment_plan_publication_history.sql`.
5. `1938_school_session_attendance.sql`.

Both 1936 files are tracked by full filename stem, not number. All five are preflighted before DDL. Existing successful ledgers require the rehearsed schema shape. Partial/unreceipted DDL blocks further writes; there is no blind retry. Apply requires the exact current main push in GitHub Actions. Future already-ready deployments perform read-only checks, with no replay. Existing migrations and clinical 040 handling are unchanged. Main and clinical schemas must be on the same verified MySQL 8 server.

Cloud operator: established owner Cloud IAM account or `github-deployer@ptonboard-dev.iam.gserviceaccount.com`. Runtime: existing private worker service account `378990906760-compute@developer.gserviceaccount.com`. Automation attribution is explicit; no application identity, human audit actor, new IAM grant, secret-value inspection, persistent job change, or ad hoc message is used. Original failed production preflight (an overly strict prerequisite incorrectly requiring surrogate IDs on composite-key legacy tables) is preserved. Corrected read-only preflight passes; no production migration had run at the time of this preparation record.

The extra backend/frontend CI jobs run in parallel with existing release acceptance. Full image builds and static packaging run once in hosted deployment. Existing resource caps, campaigns, encryption references, scanner image requirements, training importer flag and twelve unpublished/unassigned courses are preserved.

## Live verification and pending owner checks

Verify paired commit/revision identity, schema receipts and shapes, preserved flags/resources/secret references, worker/scanner readiness, public checks and a fresh bounded health window. Check the relevant agency Messages sender/inbound routing configuration without sending a test message or reading family message contents.

Normal signed-in checks remain for real clinical charts, reviewer access, family replies/cancellation, staff meeting invites/finalization/reminder timing, NLU inventory/CAPTCHA/payments, and authenticated landing/portal behavior. Live email/SMS delivery is not established by code tests or enabled settings. No historical appointments, attendance penalties, cancellations, settled fees, or client records are corrected by this release.

The first integrated main candidate `b66633f8a83f04a1c810d2a3f36aa68e3b68bdfc` was blocked before deployment by GitHub rejecting service-container references at job-level environment scope. The references were moved into the bridge step and propagated through GITHUB_ENV. Original workflow failures and cancellation receipts are retained; no feature code, build result, or production schema changed for this CI-only correction.

The next candidate `588aa3c6f36abe889095983fc1e78775bdd9fcd7` passed both new parallel jobs and communications CI. Its original older acceptance failure is retained with the native TAP and artifact ZIP hashes: four `narrivaPlanLifecycle` assertions still expected the former seven-day/visit-date default and the former reference-only selection behavior. These were updated to the explicitly handed-off current-active-plan/date-preservation and per-note selection behavior; all 20 native tests pass locally without a database or production-code change. The tests still block missing/draft/expired plans and cross-chart references, preserve source dates and prove explicit note selection leaves the automatic default unchanged. No failed run was rerun or relabeled.

A subsequent late native check on `ff03bd0e562b5b91b29561a0ca2eae7efdce03aa` found a real integration regression: normalized objective text alone prevented an achievement follow-up closing when an approved revision changed its target. The repair retains normalized text identity and restores baseline, target, direction and measurement fields to the follow-up comparison. Nine focused unit tests and all six unchanged `noteContextFollowup.mysql` cases pass on disposable MySQL 8.0.44. No original assertion was weakened. That six-case fixture is now included in the parallel core job so this contract is checked early. The original failing hosted log and reports remain retained. Production feature code now differs from the supplied checkpoint only in this reviewed release-blocker repair; no additional migration is introduced.
