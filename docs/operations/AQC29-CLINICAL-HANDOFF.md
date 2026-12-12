# AQC-29 clinical documentation

## Production Delivery Owner

The implementation is on `codex/clinical-aqc29-documentation`. The clinical work began at `eb8d79b4ce01b61f625507fd43c64fee0e698867` and incorporates the public-page changes from main `dedc52adc5cf183a7438b4a4e01e7a247cfab217`. The QA observations came from the separate candidate `e50e366df`. This change introduces no database migration, worker or configuration flag. It performs no backfill. Older task dates that have already drifted require separate review against their original intake.

| Finding | Implementation and synthetic evidence |
| --- | --- |
| CR-2 | Calendar-day reads and intake-linked queue saves retain the stored intake day. Opening a linked task hydrates the editor without a queue update. Vue opened the same December 9 task twice with zero queue PUTs. For the same task MySQL rejected the two attempted changes to December 8 and 7, allowed a manual task date change, and denied an unrelated user. |
| CR-3 and chart actions | The diagnosis section exposes Add diagnosis and Edit current set to authorized clinicians and History in either mode. Read and edit share the date formatter. A December 12 UTC audit event appears on December 11 in Denver alongside the independent service and effective dates. Names resolve within the chart agency. A missing historical name displays as unavailable. No name, date or signature is inferred from current chart demographics. |
| CR-4 | A contact entered for December 9 displays on December 9 in the grouped list and detail. Creation and update timestamps retain time-zone handling. |
| CR-8 and CR-9 | Plan and objective dates populate their structured fields from the imported source. The two-objective test retains March 9 and June 9, 2027. Competing candidates remain unresolved for provider review. An earlier signature is flagged and an ordinary later signature stays distinct from the effective date. New edits invalidate confirmation. Original uploaded source remains available. |
| Signing and supervision | For a missing precipitating-event month/year on an adjustment-disorder diagnosis, a clinician can enter the date or explicitly acknowledge the missing date on an intake or plan. Acknowledgment records the signer, time and diagnoses on the signed revision and leaves the missing date blank. It grants no exemption for unrelated signing errors. Provider-signed plans are visible to their assigned reviewer in My Work and Tasks. The review opens the corresponding plan. The native test follows it through approval and removal from the pending queue and checks unrelated reviewers and agencies. |
| CR-7 | Billing Integrity owns the signed intake, claim and draft-lifecycle corrections in [PR 249](https://github.com/imjustarunner/pt-onboarding-platform/pull/249). Keep its immutable signed snapshot and read-only opens during integration. Its migration and operational reporting request are documented in that delivery. |

## Reproduce

Use the locked dependencies and a disposable MySQL server. The repository's “Diagnosis editor and treatment-plan signing” workflow provisions MySQL 8.0.44, runs both AQC-29 Vitest configurations, rejects pending tests, runs plan precedence and exercises compiled Vue in Chrome. Use the workflow's loopback connection settings only against the test database. A socket-only local server is also supported by the test fixtures.

```sh
node frontend/node_modules/vitest/vitest.mjs run --config backend/vitest.aqc29-clinical.config.js
node frontend/node_modules/vitest/vitest.mjs run --config frontend/vitest.aqc29-clinical.config.js
node --test backend/src/services/__tests__/treatmentPlanPrecedence.test.js
node scripts/check-backend-runtime-shared-imports.mjs
CHROME_PATH=/path/to/chrome node frontend/scripts/diagnosis-editor-browser/run.mjs /tmp/aqc29-screens
(cd frontend && NODE_OPTIONS=--max-old-space-size=12288 npm run build)
```

The local backend passed 158 cases with disposable MySQL 9.5.0. The frontend passed 367 and plan precedence passed 8. The initial broader Narriva job caught a fixture that assumed an undated import could be signed immediately. It now verifies that the clinician must choose the missing effective date and that the selected date is submitted. The Narriva plan lifecycle suite passed 37 cases after this correction. None failed or skipped in those final runs. The Docker shared-import check found all 87 runtime imports. The complete frontend build verified 224 HTML entries and 2,210 modules. A first build exhausted its 6 GB heap. The passing build used the release image's 12 GB setting. Earlier local native failures identified missing clinical tables in the test fixture; the corrected disposable fixture includes the clinical context and diagnosis-set migrations. Chrome used synthetic fixture HTTP and separate native database tests exercised persistence.

## Signed-in staging acceptance still required

1. Sign a synthetic December 9 intake, then open, save, close and reopen its plan from My Work. Check the task, editor and route retain December 9. Inspect network traffic on open and distinguish the explicit save. Repeat with draft recovery enabled.
2. For H0031 and 90791 intake and for a new plan, use separate synthetic cases to enter a month/year, acknowledge a missing date, and cancel. Reopen each signed document and inspect the recorded decision. For a supervised provider, open the exact plan from the supervisor's task list, review, approve, and verify its removal. Repeat with an independent clinician and an unrelated supervisor.
3. At desktop and mobile widths check diagnosis actions, authorized editing, and read-only access. Compare the same complete set in view and edit in the practice timezone across midnight. Compare the service date, effective date, audit time, clinician and the earlier signed note after changing today's chart.
4. Enter a December 9 contact note and check the group span and detail. Import plans with one clear effective date, two conflicting effective dates, conflicting objective targets, and an earlier or later signature. Resolve conflicts, confirm, reopen and check each goal's structured dates.
5. With Billing PR 249 on the integrated source, compare a signed intake's immutable diagnosis, claim context and chart reopening after a later diagnosis change. Inspect draft queues and confirm zero writes on a read-only open.

The delivery owner controls paired releases and any rollback. A rollback must preserve recorded signatures, clinical source documents and audit history. Inspect compatibility with newly acknowledged intake revisions before rolling back a signing component or splitting the paired application.
