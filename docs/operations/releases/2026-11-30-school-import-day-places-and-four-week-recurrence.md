# Release handoff: unblock school imports and detect four-week recurrence

Source branch: `codex/school-booking-day-capacity-unblock-20261130`
Base: `origin/main` at `540c358740bad1edf366d8f0602a42501a0d98de`.

Implementation and testing only. The separate release coordinator owns integration and production deployment. This chat did not change live clients, provider access, school dates, appointments, messages, or production configuration. Git changes are authored as Codex. Native SQL tests used a disposable local database with synthetic fixtures, not production credentials or application identities.

## Problem and resulting behavior

A school-affiliated client could appear in the provider’s caseload and still fail with “No school place is available.” The school link check required an old soft-schedule grid row and accepted fewer provider-assignment types than the caseload. Cached slot IDs also survived earlier previews. Correcting the service/location therefore could leave the visit blocked.

- School import checks now verify the active client, authorized provider caseload, school affiliation, provider’s school weekday, and effective transition date independently of old timed rows. Active service-enrollment assignments use the same scoped predicate as the caseload. School schedule reads and scoped time edits use that predicate too.
- After confirmation, booking reuses a standing place or claims an empty one. If no grid row exists, it creates an **untimed standing day place**, establishes the school/provider/day assignment, and links the real appointment in a transaction. Actual appointment times are never changed to match old planning times. Existing occupied places are not reassigned.
- A fully allocated school day produces an explicit capacity warning for an already assigned client; it does not prevent importing that client’s real visit. The configured total remains unchanged, occupied places may exceed that total, and available openings stay at zero until staff reconcile capacity. It does not increase advertised capacity silently.
- Capacity counts distinct assigned clients by school/provider/weekday from standing assignments and saved places. Cancellation retains the place. A genuine conflicting standing weekday, absent school affiliation, unassigned provider school day, inactive chart, missing cutover, scheduling conflict, or signed-history restriction still requires review.
- Normal agenda imports ignore cached legacy slot IDs and link school visits automatically, including when preview found no slot ID. Signatures bind the school/client/provider/day/effective-date facts rather than a transient grid ID, allowing resumable imports to continue after creating their first place. Explicit legacy repair and provider day-planner choices remain verified.
- The import table no longer asks staff to match a timed school slot. Service/location overrides survive rechecking. The separate manual repair form is labeled optional and collapsed, shows client/day without old planning times, and is not needed for new agenda imports. School appointment end times display AM/PM; edit inputs keep canonical wall-clock values.
- Repeated source names with a consistent **28-day** cadence now collapse into one **Every four weeks** row, even before chart matching. Reviewed imports accept and save `EVERY_4_WEEKS` through the existing recurrence engine. Four weeks remains distinct from calendar-month recurrence. Weekly/two-week detection and no-evidence/irregular Once behavior remain intact.

## Validation

Commands run from the corresponding backend/frontend directory using shared existing dependencies:

```sh
SCHOOL_TRANSITION_TEST_MYSQL_PORT=33923 ../frontend/node_modules/.bin/vitest run --config vitest.school-transition.config.js
../frontend/node_modules/.bin/vitest run --config vitest.clinical-scheduling-readiness.config.js
node_modules/.bin/vitest run --config vitest.auricwell-transition.config.js
node_modules/.bin/vitest run --config vitest.chart-school-cutover.config.js
```

- School backend: **89 passed**, including **17 native MySQL tests**.
- Agenda/clinical scheduling: **155 passed; 40 skipped** in separate opt-in database suites. These skips do not include the native school tests above.
- EHR transition UI: **116 passed**.
- Parent/school UI: **238 passed**. Some UI tests appear in both configurations; counts are per suite, not a unique total.
- JavaScript syntax checks and `git diff --check` passed. Vue components were compiled and mounted by the UI suites; no production build or deployment was run.

Native regression coverage includes a service-assigned client with no legacy slot, unchanged 12:36–1:21 booking time, one untimed placement across retries, attributed assignment/audit writes, cancellation retaining occupancy, capacity overage without stealing another place, missing affiliation/day denial, signed-note and closure checks, and a concurrent legacy-slot identity change. Import tests exercise manual overrides plus stale cached slot IDs through signed batch continuation. Four-week tests verify unmatched-name grouping, exact recurring dates, retries, and stable local time across daylight saving changes.

## Release requirements and signed-in acceptance

No new migrations, environment variables, cron jobs, or mass data repair. Existing school transition schema/safety trigger from migration **1786**, standing per-day assignment schema (including **713**), and the current service-enrollment schema must already exist. The existing recurrence engine/schema supports `EVERY_4_WEEKS`. Release backend and frontend together through the established coordinator workflow.

1. In EHR Transition → Import schedule, refresh the page/options after release. Old preview tokens require a fresh preview; do not delete already booked appointments.
2. Recheck an affected school client using the correct service/location. Verify the chosen values remain selected, no timed-slot choice is requested, and the review lists the intended dates/times. Genuine affiliation/day issues must show their specific message.
3. Confirm the reviewed import. Verify the appointment time is unchanged, the standing day is reserved once, and the actual time/name/duration appears in SchoolCareBridge without billing codes. Re-preview/retry the same agenda to reuse already saved visits; retain partial-import IDs if recovery is needed.
4. Verify day-place counts for an untimed standing assignment and cancellation. If the day is over capacity, reconcile staffing/capacity separately; do not release another client’s assignment automatically.
5. Paste two or more visits 28 days apart. In recurring mode verify one row, **Every four weeks**, correct chart/service/location, all pasted dates, and the intended final date. Check local time before/after daylight saving and the saved calendar recurrence label.
6. Verify the optional repair form stays collapsed and actual school times use AM/PM. Existing genuine standing-day changes still use the deliberate roster reassignment workflow.

Ordinary paired code rollback is sufficient; there is no schema rollback. Preserve legitimate standing placements, appointments, and audit events created after release. The implementation worktree and disposable database are removed after named-branch/remote verification; unrelated working copies and shared dependencies are preserved.
