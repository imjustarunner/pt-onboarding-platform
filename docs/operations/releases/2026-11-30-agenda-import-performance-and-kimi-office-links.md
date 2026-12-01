# Agenda import performance, office links, and people search

Release request for the designated coordinator under the standing authorization. Implementation chat: no merge to main, deployment, or production application writes performed.

- Source branch: `codex/agenda-import-performance-20261130`
- Implementation commit: `6b6847b369794d91ec341cba123f7d59aa0f58ea`
- Base: `origin/main` at `a25c3605fb2220c7b9f08337cbf39a80ea4271e8`
- Target: `ptonboard-dev/us-west3`, paired `onboarding-backend` and `onboarding-frontend` through the established release process.
- Migrations: none added. Preserve the existing 1903 draft readiness guard and prior release migrations.

## Result

Agenda batches previously prepared the entire agenda before booking and again before returning each continuation. Saved and pending dates were repeatedly checked. Continuations now rebuild/hash the complete requested plan but run live appointment, school, conflict, and office checks for only the next four pending occurrences. Each occurrence still receives the scheduling lock and canonical booking checks. Authorization and practice snapshots are refreshed. Completed sources, created/reused counts, existing appointment state checks, scope binding, and plan hashes remain signed by the existing preview capability mechanism. Old preview tokens remain compatible. A fresh preview after an interruption still finds and reuses exact existing appointments; differing or incomplete records retain review/recovery safeguards.

Progress distinguishes new saves, reused appointments, and remaining checks. The request-driven importer still requires the page to remain open. It is not a durable background worker. Production throughput after release has not been measured.

Google Calendar copy inserts/patches use a five-second request timeout with SDK retries disabled; stable recovery IDs remain unchanged. Meet space creation retains its twenty-second timeout and disables automatic SDK retries. A Google failure remains advisory to a locally saved appointment and uses the existing warning/retry controls.

Manual office linking now uses the same reservation resolver as automatic booking: continuous coverage across adjacent hours, actual provider ownership, practice/building scope, empty parent reservations, no competing room use, and locked rechecks. It attaches room/building fields to the existing appointment and preserves clinical identity and recurrence. The panel can explicitly find/materialize existing approved standing reservations and link this occurrence or its saved series. It does not purchase a reservation. Ambiguous or missing rooms require review. Existing room links are not overwritten. Reconciliation returns at most ten checks per request with a fifteen-second batch budget and an ID cursor. Its starting/progress/result message is visible beside the workbench button on every tab.

The dashboard people search follows the calendar organizations selected, merges authorized organization directories with at most four concurrent requests, and deduplicates dual memberships. Selecting a person from another organization uses a shared practice for the schedule request. The lightweight directory projection checks active membership and agency role/provider access, returns professional fields only, skips public-profile/office lookups, and reports partial loading failures. Schedule access is still enforced by the existing backend endpoints. The ordinary staff directory projection retains its prior role selection.

## Validation

- Focused backend suite: 152 passing tests, including 25 native tests against disposable local MySQL on port 3351. Final cursor test was added and run after the 151-test full focused pass.
- Frontend focused suite: 51 passing tests.
- Broader clinical/scheduling suite: 176 passed; 40 optional database tests skipped because their separate fixtures were not enabled.
- Dashboard and schedule grid SFC script/template compilation passed; changed backend entry points passed syntax checks; `git diff --check` clean.
- Regression evidence includes four-pending-visit query bounds, continuation authorization/stale checks, partial failure reuse, adjacent reservation coverage, clinical identity preservation, ambiguity/occupancy rejection, ten-check reconciliation cursors, visible office results, merged people search, and Google request options.
- Full production frontend/backend builds remain part of coordinator CI/release validation. No duplicate dependency installation or frontend build artifact was created here.

## Production diagnostic receipt

On 2026-12-01 around 05:00–05:17 UTC, the established Cloud IAM login `michael@plottwistco.com` read only request timestamp, status, and latency fields for agenda preview/commit requests on `onboarding-backend`. The latest ten inspected requests returned HTTP 200 and ranged from approximately 13 to 142 seconds. No application login, client payload, credential, or secret was read. Production application rows written: 0. Messages sent: 0. No temporary application access was issued, so no retirement is required. Code commits are attributed to `Codex <codex@openai.com>`.

## Release verification and existing appointments

After paired deployment, use the owner's normal signed-in session or a separately approved scoped automation identity:

1. In My schedule, choose All organizations and search for Kimi. Open her schedule through an authorized shared organization; compare with a single-organization search.
2. In EHR Transition select the relevant practice and Kimi, then run **Link existing office reservations**. Record checked/linked/unmatched counts and inspect representative saved appointments. The implementation chat has not repaired or verified Kimi's live records.
3. Open an unlinked in-person appointment covered by adjacent reserved hours. Expand its office panel; select the reservation or use **Find and link matching reservations**. Verify the same appointment/clinical session survives, the room is attached, and unavailable/ambiguous rooms explain the stop.
4. Retry an interrupted agenda. Confirm exact matches are reused, new/reused counts are separate, only remaining visits are created, and school/day setup and notices still work. Measure batch latency in production; do not interpret local query-count tests as a production timing guarantee.
5. Verify a telehealth import and its reminder link, including the existing Google failure/retry path.

The source also touches `ScheduleAvailabilityGrid.vue`, `DashboardView.vue`, and appointment office services; integrate carefully with the concurrent session-workflow/retest branches. Rollback is the previous verified paired application release; there is no new schema or data backfill to reverse.

## Storage

Task worktree: `/private/tmp/pt-agenda-import-performance-20261130`. Reused dependencies via symlinks only. Disposable MySQL directory: `/private/tmp/pt-import-performance-mysql-20261130`; server shut down after validation. Remove these task-owned paths after the branch is pushed and verified; preserve all other checkouts and personal artifacts.
