# Agenda import, video readiness, and recurring appointment end dates

## Release source

- Branch: `codex/transition-agenda-meet-recurrence-20261129`.
- Base: `da6593b1da9cb5a77a14b0ea0c739d06fadf35eb` from `origin/main`.
- Integrate after or alongside the already queued staff scheduling handoff: `codex/transition-staff-scheduling-20261129`, commit `efb20a6fc6e87b53798364146e9466af1aad463b`. The two branches overlap in the agenda-import service; retain both the staff actor forwarding and the batching changes.
- Designated release coordinator owns integration, migrations, paired backend/frontend deployment, monitoring, and live verification. This implementation chat did not deploy, send messages, or change production appointments/accounts.
- Existing target: `ptonboard-dev/us-west3`, `onboarding-backend` and `onboarding-frontend`.

## Required migration and runtime dependencies

Apply **`database/migrations/1897_appointment_series_end_dates.sql`** before enabling the paired application release. It creates one metadata table containing the agency/provider/client-series key, chosen end date, revision, pending cancellation reference, and actual updating staff member. It creates no appointments and modifies no existing schedule or clinical record. The migration was applied twice successfully in disposable MySQL.

Existing series do not require a backfill: the editor reads their saved cadence and last active booked date until an explicit end date has been saved. Existing appointment-change queue, calendar, clinical linkage, office reservation, and school-link migrations remain dependencies. School linking still requires migration 1786 and its trigger.

The existing `appointmentSeriesCancellations.processPending()` worker must run. A submitted end-date shortening is queued; the UI polls and reports when processing actually completes. Do not represent queued dates as already free. A failed operation remains visible with the existing signing-user retry action.

## User-visible changes

1. **Paste location matching.** Plain Telehealth/Telemedicine/Virtual/Video selects the active client-at-home location (POS 10) when exactly one such location exists. An explicit away-from-home label retains its own mapping. Missing or ambiguous home locations still require review. Both exact-date and recurring paste modes use this shared resolver. Copied `Agenda for …` headings and Today/Tomorrow/Yesterday suffixes on dated headings no longer create bogus client rows.
2. **Resumable imports.** Schedule creation proceeds in signed batches of up to four occurrences, stopping between occurrences after its time budget. The UI continues successive batches and displays progress. Each continuation rechecks authorization, identity, source matches, conflicts, and the approved plan. Saved rows remain durable after an interrupted request; the same reviewed paste can be previewed and retried without recreating matching appointments. Booking warnings, including failed Google link preparation, appear in the import result.
3. **Video readiness.** A saved appointment's editor reports ready versus still needing preparation instead of always saying the link will appear after booking. Authorized scheduling staff can retry preparation from Info; only the assigned provider receives the private host URL. For a managed provider converted to Group/password login, new Meet rooms use the existing configured app organizer rather than attempting to host as the provider's unlicensed Group address. The existing platform video setting must be Google Meet, and its organizer must be licensed and correctly authorized. This code changes no integration settings or credentials. Existing saved meeting URLs are retained.
4. **Session Pin and Conversa.** They appear alongside each other on wider appointment modals and stack on narrow screens. Existing edit, visibility, and communication permissions remain intact.
5. **Recurring end dates.** Info and Edit show the cadence, chosen end date, last booked session, and upcoming count from any occurrence in the series. Staff/providers can preview an inclusive end date, inspect added/removed dates and cancellation notes, and explicitly confirm their signature and normal scheduling notifications. Changing the input clears the prior review.

Shortening a series queues the existing signed cancellation workflow from its first visit after the new boundary. The chosen boundary is saved atomically with queue creation. Earlier visits, clinical history, and signed notes are retained; future appointments and calendar facets are canceled through their established release path, reminders are stopped, and ordinary clinical/billing protections still apply. The standing provider room reservation is kept so its freed client time can be reused.

Extending a series creates only the additional cadence dates through the chosen end date, using canonical appointment booking and linkage in resumable batches. Existing canceled rows are not reactivated. Local session time is preserved across daylight saving changes. Current conflicts, active service/care eligibility, school-slot identity, and any same-day service acknowledgment still apply. Existing room reservations are reused through the normal office booking service; a standing client room plan must cover the additional dates before that plan's sessions can be extended. Office visits without a room reservation remain visibly identified as such. Completed or started visits cannot be removed by changing a series boundary.

## Validation

- Scheduling regressions: **1,751 passed**, 110 optional scenarios skipped. Local Node 22.12 uses `NODE_OPTIONS=--experimental-sqlite` for the SQLite-backed fixture.
- Clinical scheduling readiness: **119 passed**, 37 optional scenarios skipped. This includes **3 disposable MySQL checks** exercising migration reruns, persisted agency-scoped boundaries, stale revision rejection, real calendar release, conflict checks, and booking the freed time for another client. Clinical cancellation orchestration is covered by the existing signed-workflow tests; the SQL fixture does not send messages or create real claims.
- Video choice and room regressions: **173 passed**, 8 optional scenarios skipped.
- Schedule UI regressions: **419 passed**.
- Transition/import UI regressions: **106 passed**.
- All six changed Vue components passed script and template compilation; `git diff --check` passed. No production frontend build was run in this storage-constrained implementation checkout; the coordinator's paired release build remains required.

Suite totals overlap. All data and identities used for validation were synthetic. No production Google/carrier/payment calls were made.

## Coordinator acceptance

- [ ] Retain the queued staff scheduling fix and integrate this branch. Record exact source and deployed commits in the receipt.
- [ ] Apply migration 1897, then deploy the matching frontend/backend through the established process. Confirm the series cancellation worker is running.
- [ ] Paste a synthetic representative agenda with `Agenda for …`, a dated Tomorrow heading, and Telehealth visits. Verify only real visits appear and home location/virtual modality are selected in both paste modes.
- [ ] Resume the previously interrupted agenda by previewing the same paste. Confirm existing appointments are reused and batch progress completes. Review any reported link/calendar warnings rather than treating them as booking failures.
- [ ] As a normally signed-in scheduling staff member, open a saved virtual appointment and verify readiness/retry. As its assigned provider, verify the link appears in Info and opens successfully. Verify a converted provider and an authorized guardian can actually join using the configured app organizer; link creation alone does not prove the full live meeting experience.
- [ ] Confirm Session Pin and Conversa are side by side at desktop/modal width and remain usable on mobile.
- [ ] From a later biweekly occurrence, preview an earlier end date such as January 1. Check the exact affected dates/notes, confirm, and wait for completion. Verify no earlier appointment changed and a different client can book one released time without an old appointment/calendar conflict.
- [ ] Extend a series, including dates across daylight saving time. Verify cadence, local times, appropriate service/location, school linkage where applicable, room coverage, and no duplicate appointment/clinical/billing links after a safe retry.
- [ ] The six previously requested provider activation holds remain **Gini, Nicole, Aneta, Chase, Liz, and Tracy**. This branch changes no provider activation state.

## Rollback

Use the coordinator's previous verified paired release if required. The additive metadata table can remain; do not delete cancellation jobs, signed changes, appointment history, or user-created bookings during rollback. Resume or reconcile any already accepted cancellation job through its existing workflow and actual signing identity.
