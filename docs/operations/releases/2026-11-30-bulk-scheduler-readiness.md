# Urgent bulk scheduler release handoff — November 30, 2026

Implementation branch: `codex/bulk-scheduler-readiness-20261130`. The exact implementation commit is the commit containing this handoff; capture it with `git rev-parse HEAD` after checkout and record the integrated release SHA separately.

Dependency: `efcf17c260322f7c4bb5e06b0e06d5eab4de8093` (`codex/transition-staff-service-booking-20261130`), including its HCBS classification, staff import authorization, school setup and retry recovery. This branch builds on that handoff; do not reapply it if already integrated. The implementation chat does not merge main or deploy. Release target remains `ptonboard-dev/us-west3`, paired `onboarding-backend` and `onboarding-frontend`, through the established coordinator process.

## Requested behavior

The owner's latest November 30 instruction is to open session booking for everyone who is ready, superseding the earlier one-week ITSCO cohort holds for scheduling. This release opens **all active client-facing ITSCO providers**, including new eligible providers. It changes scheduling readiness only; account conversion, Google access and note-writing readiness remain separately tracked.

- Migration **1901_itsco_open_session_booking.sql** sets ITSCO agency 2 (`slug=itsco`) to booking enabled for all providers, clears prior per-provider rollout entries into an append-only migration annotation, increments policy revision and sets `providerActivationRequired=false`. The previous history and unrelated feature flags are preserved. Its marker makes reruns idempotent; an explicit pause made after this rollout remains effective. Other agencies and ITSCOLLC demo data are untouched.
- Shared booking gates stop coupling scheduling to password/mail/account conversion once that flag is false. Authentication, active agency membership, client-facing care eligibility, assigned caseload, service permissions and subsequent explicit booking pauses remain enforced. No role, credential, compensation, SSO setting or identity is elevated or altered.
- Confirmed bulk school appointments establish missing transition/day connections and untimed standing places for clients already affiliated with the chosen school and assigned provider. They require neither a legacy time match nor a manual transition-date setup. A provider's bulk booking cannot create a new school affiliation. Public/manual linking routes retain their existing restrictions. EHR appointment times remain authoritative; cancellation does not free a standing school place.
- The bulk location picker is now a searchable app combobox. Equivalent configurations collapse to one choice while retaining the current/default saved ID. Different school, physical/billing office, address, modifiers or credentialing configuration remain distinct and labeled. This is display cleanup; existing location rows, appointments and billing associations are preserved.
- Clients show full names and school names, group by school affiliation and can be searched by either. Legacy primary-school affiliations are included.
- Start/end times, editable duration and a total across materialized visits are visible. Psychotherapy duration changes select the matching available service, using the same duration bands as Note Workspace. Non-psychotherapy codes are retained. An unavailable duration/code combination requires review rather than inventing an unsupported service. Attendance defaults to Client Only. School/client defaults and a uniquely available service or office are initialized; genuinely ambiguous locations remain explicit choices.
- Per-visit repeats include once, weekly, every 2/3/4 weeks and monthly. The server and UI limit bulk materialization to **30 calendar dates inclusive of the selected schedule date** (date through date+29), with an optional shorter end. No silent year-long bulk series. A repeat with only one occurrence inside that window still retains its series identity so it can be extended. The reminder to extend appears before booking and in the saved result.
- Bulk booking now continues signed server batches to completion, shows progress, and reports confirmed saves on interruption. Rechecking/retrying reuses matching appointments; conflicting details still require review.
- Scheduler overlay stays within the viewport with its own scrolling/sticky return control. The app choice menu appears above the scheduler. Review errors are focused/scrolled into view.

## Validation

Use the task-owned disposable MySQL port; never a production proxy. Commands from repository root:

```sh
frontend/node_modules/.bin/vitest run --config frontend/vitest.bulk-scheduler.config.js
BULK_SCHEDULER_TEST_MYSQL_PORT=3348 SCHOOL_TRANSITION_TEST_MYSQL_PORT=3348 AURICWELL_AGENDA_MYSQL_TEST=1 AURICWELL_AGENDA_TEST_MYSQL_PORT=3348 frontend/node_modules/.bin/vitest run --config backend/vitest.bulk-scheduler.config.js
```

Results: 86 UI tests and 222 backend tests passed, with no skipped tests. Backend checks include five native migration tests, 22 native school transition tests and four native agenda/locking/retry tests. Covers JSON boolean semantics, idempotent migration reruns, preserved history/settings, future providers, later pauses, unauthorized/cross-practice denial, self/assigned-client scope, all repeat frequencies, bounded/forged end dates, DST preservation, signed continuation, duration/code updates, grouped school labels and safe equivalent-location cleanup. Syntax and `git diff --check` passed. No dependency installation or full build was required; existing dependencies were reused. A harmless existing Vue macro warning appears in the calendar suite.

## Release sequence and live acceptance

1. Integrate the dependency and this implementation branch, recording exact source/release commits. Follow established CI checks and paired build/deploy procedure.
2. Deploy the updated backend before applying migration 1901, since older backend code still enforces conversion gating. Apply 1901 once through the normal migration process, then deploy the matching frontend. Other required schema is the existing school-transition, appointment recurrence/series and booking infrastructure from the dependency. No other migration is added here.
3. Verify agency 2 is `itsco`, `enabledForAllProviders` is JSON true, `providerActivationRequired` is JSON false, revision incremented and the migration history annotation exists. Verify row count: exactly the intended agency changes on first application; zero on a repeat. Do not print entire feature flags, credentials or client data. Record actual Cloud/CI and migration execution identities.
4. Verify booking-access for Mariela through normal signed-in use or authorized scoped tooling; the obsolete coming-soon/conversion banner must be absent. Verify another previously held eligible provider and a new eligible provider. Do not impersonate either or mint sessions. Have the owner/Mariela complete the signed-in acceptance when scoped application access is unavailable.
5. Using controlled test clients, verify own-caseload school booking, searchable distinct locations, 45-to-60-minute code update, Client Only attendance, biweekly and monthly choices, 30-day cap, progress through a five-visit weekly series, safe retry and school capacity display. Check the header and return control at small viewport sizes. Verify a foreign client/agency remains denied. Do not submit claims or clinician attestations for tests.
6. Send the specifically authorized Mariela notification below **after live release verification**, and record the receipt. It has not been sent by the implementation chat.

## Mariela notification: owner-authorized delivery after deployment

The owner explicitly authorized this email in the November 30 request, using a Technology sender if necessary and Michael's signature. No further send approval is needed for this audience/content. The approved message is in `2026-11-30-bulk-scheduler-mariela-email.txt` beside this handoff.

- Resolve **Mariela Duran's** current authorized contact email from the ITSCO provider directory using scoped application access. Do not guess an address from her name.
- Prefer the existing verified/granted ITSCO Technology shared alias (preflight `technology@itsco.health` if configured); use that same approved shared alias as Reply-To. Send through the Codex Assistant automation identity with its actual audit principal. Michael Mendez's approved signature is message content; do not authenticate or audit as Michael.
- Persistent request ID: **`e629b3c5-0ccf-47e7-8f1a-73ed8286b496`**. Owning agency: **2**. No CC/BCC required. The subject and body are exact in the `.txt` file. `portalButton:false`.
- Use `backend/src/scripts/sendCodexAssistantEmail.mjs --preflight` and then the same workflow without `--preflight`, with identical request ID and payload, through the already authorized Cloud/IAM scoped mail identity. Never read or expose secret values. Follow with the same request ID to verify/retrieve the sent receipt; do not create a fresh request on uncertain delivery. Record the communication reference, actual sender, timestamp and outcome.
- If the approved mail identity, directory resolution or sender grant is unavailable, record the concrete dependency and leave this send pending; never send a premature “live” notice or assume a human session.

## Limits and rollback

No production data was inspected, changed or deleted by this implementation chat. No production deployment or email delivery occurred here. Live access, office inventory and vendor delivery still need acceptance through authorized identities. The migration opens clinical scheduling; it does not auto-finalize imported clinical records or bypass billing/clinical review. The bulk 30-day limit does not shorten existing series or restrict a separately reviewed series extension.

For rollback, record previous verified frontend/backend revisions and the migration annotation before deployment. If needed, pause affected booking through normal authorized controls and restore the previous verified paired release. Policy restoration must be an explicitly attributed append-only correction using the saved prior entries, with a new revision; do not erase original history or replace unrelated settings. Reconcile saved appointments before retrying. Do not undo valid bookings or resurrect canceled visits automatically.
