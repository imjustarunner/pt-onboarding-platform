# Appointment reinstatement release handoff

Branch `codex/appointment-reinstatement-20261210` is based on remote main at `29da9a8912dff4f2833fa0b0a68c33ea232093d6`. The implementation completion message identifies the full verified remote commit.

**Awaiting the separate release chat. Not deployed.**

## Behavior

- **Undo cancellation** appears when the appointment change completes, including a completed staff series cancellation. **Reinstate appointment** appears on canceled calendar items and their retained session details.
- Staff review the original dates and select one visit or upcoming visits from the exact staff cancellation operation. The visit retains its appointment ID, participants, provider, service and documented history. Its status returns to scheduled so the family can respond under the existing session rules.
- Each reviewed date is checked against current provider, participant and room availability. Confirmation checks the reviewed state again under the existing client, provider, office, appointment-change and notice locks. The selected main-plane changes commit together. Conflicted dates can be left out. Staff can check a different time for a virtual visit with the original duration, or open the normal booking workflow for a replacement when there is a conflict.
- Pending cancellation notices are suppressed. Staff can choose a correction for dates with sent or uncertain cancellation notices. The existing notice queue applies recipient permissions, consent and channels. Reminders are rebuilt from the saved appointment settings. A previously linked Google Calendar copy uses the existing recovery workflow with guest updates turned off.
- The signed cancellation workflow, original canceled status/time, actor, cancellation evidence and user-entered restoration reason are retained in an encrypted audit record. Clinical cancellation notes and signatures remain in place. The current signed-workflow slot is released so a later cancellation can create its own signed note and notices. The durable follow-up queue reconciles clinical encounter state, reminders, correction notices and an existing calendar link. Failed follow-up can retry without changing the saved appointment again.
- A full staff-series restore can resume captured generation settings when the same cancellation owns the stop and all its still-upcoming dates have been restored. Older cancellations can recover their saved upcoming occurrences. Automatic generation resume requires the captured stop settings. Existing explicit series end dates retain their own controls.

Past visits, voids, no-shows and other final outcomes stay in their attendance correction workflows. Ended services, changed clinical or claim records, fees, package credits, waivers, attendance consequences and paid time require the appropriate review. A replacement is a separate booking. No production appointments, data, configuration, notices or calendar copies were modified during development.

## Release requirements

1. Apply main migration `database/migrations/1961_appointment_reinstatements.sql` using the standard runner before the paired backend/frontend rollout. Verify the ledger, exact file hash and physical table/indexes. SHA-256 `c586acc6b647437d60abd768d771f09757fe9d4c29ab6937897dfdb5d3965fa0`.
2. Use the existing application encryption, appointment, calendar, billing and scheduling tables. There is no clinical migration, new environment variable, dependency or independent worker to enable. The existing session notification leader drains the new follow-up queue. Ensure the rollout does not leave two revisions dispatching, and observe follow-up rows in `pending` or `review` after release.
3. Verify a synthetic future single cancellation, a series with an unavailable date, and pending versus already accepted notice handling through a normally authorized account. If testing Google or correction delivery, use only the authorized synthetic calendar/recipients. Verify the restored appointment and the original signed cancellation separately.
4. Retain the audit table on rollback. After a restoration commits, finish or review any pending follow-up before retiring the runtime that handles it. A rollback must preserve the restored schedule rows and original audit records.

## Validation

- Backend schedule feedback suite with the disposable MySQL instance, 577 passed, zero failures or skips. Includes nine reinstatement SQL cases and reinstatement notice copy. Covers exact appointment identity, membership and series scope, room uniqueness, stale conflicts, rollback after the first date is written, signed-record retention, notice suppression and correction, retry and Google recovery with a mocked Google call.
- Frontend schedule feedback suite, 480 passed, zero failures or skips. Covers the two review entry points, date selection, conflict display, alternative booking handoff, correction choice and stale review handling.
- Existing recurring end-date MySQL suite, 3 passed, zero failures or skips.
- Existing cancellation and rescheduling release suite, 348 passed, zero failures or skips, including six office rescheduling cases against disposable MySQL.
- Full Vite application build passed in 1m 40s. It produced existing mixed static/dynamic import and large chunk warnings. JavaScript syntax, migration parsing, and Git whitespace checks passed.

Intermediate issues corrected during validation included test fixtures missing the newly captured recurrence query results, notification worker fixture isolation, the room link comparison for decimal JSON numbers, MySQL prepared LIMIT binding, and keeping the original argument shape for voiding. The recurring date suite initially rejected the socket path guard and then passed via its expected task-owned local path. Office SQL tests initially skipped while the database was socket-only.

Live deployment/readiness, browser validation with an authenticated application account, network calendar updates, actual notification delivery and production database checks were outside this implementation run. Public-site asset generation beyond the application Vite build was not run.
