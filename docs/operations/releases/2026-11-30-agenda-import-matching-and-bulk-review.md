# Release handoff: agenda matching, recurring source rows, and bulk location review

Source branch: `codex/agenda-import-matching-bulk-review-20261130`

Base: `origin/main` at `ca3de5cdbab61370459e0da7010d122e8b2e07ac`.

Implementation chat only. Commit and feature-branch push are authorized. Integration, promotion and production deployment belong to the owner's designated release coordinator. This handoff requests release through that existing process; this chat performs no production deployment or application data changes.

## Resulting behavior

A copied TherapyNotes agenda with four Wednesday 3:30–4:30 p.m. visits labeled `First (First) Last: Therapy Session (90837) - Telehealth` now becomes one weekly review row in **Schedule as recurring**. The importer strips copied Markdown navigation/link formatting, recognizes preferred-name variants, and selects the authorized chart when uniquely identified.

Repetition is also recognized before chart matching: an unmatched or ambiguous repeated source name produces one weekly row requiring one chart selection. This grouping never grants chart access or silently chooses between candidates. Dates, time, service and setting still appear while the chart is unresolved. Once the administrator links the chart, the whole series is checked using that chart. No repeating evidence means **Once**. A deliberate frequency edit is preserved on subsequent reviews. Separate source names, time slots, services, reviewed location choices and explicit one-off selections remain separate. Later visits for another client no longer suppress an otherwise consistent weekly/biweekly pattern; same-client weekday/time changes and cancellations remain conservative.

Plain Telehealth means client at home, POS 10. Explicit away-from-home Telehealth remains POS 02. The saved client/agency office defaults can disambiguate office-specific service locations; genuinely equivalent duplicates use a stable canonical choice. Different billing offices, modifiers or credentials are not arbitrarily collapsed. When office selection is unresolved, Telehealth setting and the service suggestion remain filled, and the administrator can search/select the correct location once for a group. Payer billing overrides remain in their existing billing workflow.

The import review now offers:

- Searchable client, service and location choices, including defaults. Choices retain authorized caseload/agency scope; locations display office/base information and IDs to distinguish duplicates.
- Filters by client/name/code/location, appointment date, client's assigned school, and setting.
- A separate bulk selection column, **Select shown rows**, searched service/location choices, and **Apply to N selected rows**. These controls do not change which rows are included for booking. Changing a filter clears selection to prevent hidden rows being changed accidentally.
- Explicit location edits derive the care setting, clear stale school slots and incompatible service choices, and invalidate the old approval. A deliberate correction from the pasted setting is shown as a warning. Every affected row must pass a new preview, including actual school assignment checks.
- Telehealth/in-person row counts and a total telehealth appointment count in the checked preview. A pasted Telehealth visit is not automatically converted to a school visit just because the client attends a school.

Search lists are keyboard-accessible comboboxes; their menus render outside the table's scrolling container. Typing filters choices and does not silently change the saved selection. Enter/click selects, Escape restores, and clearing is explicit.

Existing canonical booking, timezone validation, conflicts, source fingerprints, signed preview/batch continuation, school planning-slot linkage, normal notifications, and safe retry behavior remain in use. Existing appointments are reused on retry. This feature does not delete or automatically reschedule already booked visits.

## Validation

Run from the isolated worktree, using the existing dependency installations:

```sh
node frontend/node_modules/vitest/vitest.mjs run --config backend/vitest.clinical-scheduling-readiness.config.js
node frontend/node_modules/vitest/vitest.mjs run --config frontend/vitest.auricwell-transition.config.js
```

- Backend: **152 passed**, **40 skipped**, 15 passing files and 4 skipped files. The skipped suites require opt-in disposable MySQL; no local task database was listening, and no production database was used.
- Frontend: **114 passed**, 13 files, including searchable-choice keyboard/mouse behavior, bulk editing limited to the selected school/day, keeping Include independent, approval invalidation, and linking an unmatched weekly row once.
- Vue SFC script/template compilation and `git diff --check` pass.
- Synthetic regressions cover linked/bold whole-page pastes, duplicate preferred names, fully unmatched/ambiguous recurring source names, chart-selection scope, exact local time, weekly end dates, Once fallback, distinct time slots, different billing-office identities, explicit school corrections and rejection of unassigned schools.
- The main paste regression completes a signed batched commit using test doubles, then previews the same agenda again and finds all seven appointments already scheduled with no new duplicates. This does not claim live delivery or database integration verification.

## Release requirements

No new migrations, environment settings, dependencies, cloud identities, or backfills. Release the backend and frontend together. The source includes the existing recurring-room and booking-job release already in the base; do not redeploy an older pre-base backend alongside this frontend.

After deployment, the owner should refresh the transition page and **Refresh provider options**, then re-read the paste and review the result before booking. Old browser previews must be regenerated.

Signed-in acceptance checks for the coordinator/owner:

1. With synthetic test charts, paste four weekly visits including linked date/time lines and `First (First) Last`. Confirm exactly one row, correct assigned chart, 90837, 3:30 p.m., client-at-home location and Weekly. Expand the dates through the selected end date.
2. Paste a repeated name with no chart match. Confirm one weekly row, creation blocked, and one chart selection resolving the series. A single nonrepeating source visit must show Once.
3. Review Telehealth using the setting filter and counts. Confirm explicit away-from-home stays away-from-home; ambiguous office choices require selection rather than a guess.
4. Filter a school and appointment date, select those rows, search/apply the school location, then re-check. Confirm unrelated rows/Include choices remain intact; setting changes to In person; wrong-school assignments still block creation.
5. Complete a small reviewed import. Confirm the saved appointments retain Mountain Time, existing room/link generation works normally, and preview/retry does not duplicate them.

Rollback is the standard paired frontend/backend rollback to the previous verified release. No schema rollback is needed. Saved appointment records must be retained and reconciled through normal application workflows.
