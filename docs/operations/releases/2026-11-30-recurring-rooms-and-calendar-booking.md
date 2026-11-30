# Recurring rooms, reliable appointment booking, and schedule usability

Implementation handoff for the designated release coordinator. Nothing in this chat was merged into main, deployed, sent to a family, or used to modify production appointments or notification enrollments.

- Source branch: `codex/series-room-and-schedule-polish-20261129`
- Base: `ffba19797817272453cc91ec1236a4367f307f00`
- Repository: `imjustarunner/pt-onboarding-platform`
- Requested release target: existing paired `onboarding-backend` / `onboarding-frontend`, `ptonboard-dev`, `us-west3`.
- The final source commit is supplied in the implementation chat. Release integration, production actions, and the live receipt belong to the designated coordinator under the standing authorization.

## Resulting behavior

### Correct times and background progress

The canonical appointment controller previously passed the entered local wall-clock time to a Google Calendar adapter that expects a UTC instant. An 08:00 Denver booking could therefore produce a 01:00 Calendar copy; later synchronization could move the local event to that earlier time. Calendar mirroring now uses the persisted appointment's UTC start/end. Regression tests cover single and N-occurrence bookings at 08:00 across the November DST change.

Canonical bookings from My Schedule now enter a durable background job, using the same progress surface as reserved-office bookings. This covers virtual sessions and canonical in-person bookings; existing reserved-office jobs continue through their established path. Recurrence, package, conflict and same-day checks still apply. Request IDs deduplicate accepted submissions. The worker rechecks the requesting user's current access, publishes committed appointment receipts progressively, and preserves partial IDs on failure. It does not automatically replay an ambiguous or interrupted booking. Optional office requests remain associated with the saved appointment or series; an office-request failure is reported separately without discarding saved sessions.

The new appointment job worker runs through the existing scheduling-maintenance gate every three seconds. A stopped worker's expired job requires review; do not blindly resubmit its entire series. Scheduling a future session no longer offers an immediate room-launch button outside its join window.

### Recurring virtual rooms

A room is isolated by agency, provider, client, and exact recurring series. Separate clients and separate series do not share rooms. The app creates one Google Meet space for a new series, persists the Google space resource name and organizer where available, and reuses it across its future occurrences. Trusted agenda imports attach the series identity before preparing the first room.

Existing appointments are retained. A bounded maintenance pass scans upcoming appointments within 14 days and prepares/adopts missing series rooms, at most four preparations per minute per worker. Previously generated appointment rooms can be adopted. Future occurrences beyond the scan horizon resolve the same saved series room. Room preparation remains available on demand. An underway visit keeps its previous room.

The Modality card contains room readiness, preparation, and provider-only reveal/copy/join controls. Only the assigned provider may reveal or replace the private room URL. The provider may save a validated HTTPS Doxy room with an explicit future-session confirmation and expected revision. Append-only versions make later visits and future reminders use the replacement while earlier or underway visits retain their previous destination. Already-sent emails are not rewritten.

Google documents meeting spaces as persistent objects that can host multiple conferences over time; this implementation does not promise an immortal meeting code: https://developers.google.com/workspace/meet/api/guides/meeting-spaces-overview .

### Support link delivery and guardian privacy

Notifications has a Send virtual session link panel. It offers authorized account-linked clients/guardians and currently permitted email/SMS channels. It does not expose the provider URL to support or authorize recipients through a phone match. Billing-only, restricted, unlinked, or limited recipients are excluded.

The selected recipient/channel enters the existing reminder delivery queue with `rule_key=virtual_link`. Current guardian access and channel consent are checked again at delivery. This explicit send works for upcoming or ongoing sessions and has its own short duplicate-send guard, independent of the ordinary 24-hour extra-reminder cooldown. Failed room authorization blocks delivery instead of sending an email/text without its promised link. Ordinary reminder policies remain in place.

### Recurrence, cancellation records, and closing

- Recurrence has its own Info card; the repeated text under When is removed.
- Edit puts existing-series end-date controls under Date & Time, styled with the rest of the editor.
- New future-series cancellations create one signed summary chart note on the first canceled visit, listing affected dates. Later visits reference that note through the verified operation. Each visit still completes its cancellation workflow, claim blocking, calendar release, copay/credit handling, and audit trail. Existing queued operations retain their original documentation behavior. No existing signed chart note or audit event is rewritten.
- A read-only future note tab no longer traps X, Close, or Back to schedule by attempting a prohibited note save. Editable started-session drafts still must save successfully before closing.
- Empty Session Pin tools omit the duplicate heading. Schedule pins use the established SVG mark rather than an emoji.

### Schedule defaults and other UI fixes

A versioned, one-time preference rollout applies Monday-first weekdays, automatic visibility for scheduled weekend days, My office rooms on, XL rows, 12-hour time, automatic timezone display, and client initials. Later deliberate preferences persist. Available-room counts are a separate control and are not enabled by this rollout. The migration runs as each signed-in user opens their calendar; it is not a bulk administrator rewrite of every provider's settings.

Today and previous/next navigation appear beside Viewing, before the date-range divider. A disabled scheduling action explains its missing requirement and remains usable by mouse or keyboard to reveal that explanation. Next Level Up uses the bundled +1 mark even when an uploaded appointment icon is absent.

### Kiosk arrival notifications

Provider arrival alerts are wired through the existing in-app, email fallback, and consented workforce-SMS paths. Kiosk alerts now require workforce approval without the unrelated polling-purpose requirement, while preserving the configured staff sender and refusing a fallback to a client-care number. Tests cover NLU and Inner Strength agency routing. Enrollment preferences now show arrival setup blockers instead of treating an active client texting number as proof of employee texting readiness.

**Production configuration is unverified in this implementation chat.** The supplied Notifyre screenshot establishes active client-service numbers, not the separate workforce sender, signed employee enrollment, notification master switches, or final delivery. No staff choices or sender registrations were changed here.

## Migrations and deployment requirements

1. Integrate on top of migration 1897 and its release receipt. Apply, in order, `1898_appointment_virtual_rooms.sql` and `1899_appointment_booking_jobs.sql` using the established canonical migration ledger. Both migrations are additive and idempotent table creation. Check actual columns and indexes rather than assuming an existing table matches the new schema.
2. Confirm the existing family-billing encryption key Secret Manager reference is configured for the backend: `FAMILY_BILLING_ENCRYPTION_KEY_BASE64`, with the existing key ID/rotation settings as applicable. No new secret value is introduced. Background booking inputs use authenticated AES-GCM encryption and fail closed if that key is unavailable.
3. Confirm existing Google Meet integration/organizer configuration and scheduling-maintenance worker gating. Do not create application JWTs or use human application sessions to prepare rooms from the release chat.
4. Deploy backend and frontend together. Start workers only after both new tables exist. No data backfill command, subscription cancellation, provider activation, family send, or mass appointment deletion is required by these migrations.
5. Keep new tables and queued/completed job evidence during rollback. Reverting code does not undo saved appointments or sent messages. Pause/drain the affected worker before rolling back, reconcile accepted jobs, and never submit their entire series again just because progress is temporarily unavailable.

## Required live verification and existing-data follow-up

These steps belong to the release coordinator and normal authorized app users; they were not executed here.

- Book an 08:00 Denver synthetic/demo virtual session once, after N occurrences, and with the one-year/no-end-date choice. Observe background progress and confirm first and later dates remain 08:00 after a reload, week navigation, and Google synchronization, including a DST crossing.
- Check an existing recurring series such as the reported case without deleting it. Confirm one room, provider-only reveal, support preparation, and a Doxy replacement on a future occurrence. Verify an earlier/underway occurrence stays on its old destination.
- Use controlled authorized recipients to verify one email and one opted-in SMS link delivery, reply/consent handling, and revoked/restricted guardian denial. Inspect actual delivery results, not just the queue-accepted response.
- Shorten a synthetic series and confirm one summary chart note, one cancellation audit per removed visit, claims blocked as appropriate, copays reconciled, and released slots actually bookable. Confirm signed notes and standing office reservations are preserved.
- Confirm modal close controls from a future note tab, the defaults and later preference changes, and the compact NLU mark.
- For NLU and Inner Strength, inspect the configured staff sender (`companyEventsSenderNumberId`), its approved workforce registration, and the intended employee's signed arrival-text enrollment and notification settings. Perform a normal authorized kiosk check-in and inspect the dispatch result/log. Do not substitute an active care/reminder number or force an opt-in to make a test pass.
- **Previously shifted live appointments are not automatically repaired.** Compare canonical and Google-copy times with original booking evidence and the owner's confirmed intended local time. If the canonical appointment is correct, reconcile its Calendar copy from that authoritative instant. If a wrong Google copy already changed the canonical appointment, review each affected series before correcting it through the normal authorized scheduling workflow. A blanket `+7 hours`, deletion/recreation, or rewriting historical audit events would be unsafe, especially around DST and completed care.

## Validation

All tests use mocks, controlled fixtures, or task-owned local synthetic MySQL schemas. No production credentials, sessions, client records, or sends were used.

| Check | Result |
| --- | --- |
| Broad scheduling suite | 1,768 passed; 110 optional database cases not enabled. Expanded summary-note workflow tests included. |
| Schedule feedback/UI suite | 422 passed |
| Video choice, private room and guardian join suite | 173 passed; 8 optional database cases not enabled |
| Clinical/agenda/recurrence readiness suite | 120 passed; 37 optional database cases not enabled |
| Focused room, async booking, consent, kiosk and real MySQL suite | 146 passed, including 4 real database scenarios |
| Note panel, room UI, link share and preference rollout | 32 passed |
| Staff communication choices UI | 7 passed |
| Consolidated cancellation workflow target | 16 passed |
| Source validation | 50 JavaScript files passed syntax checks; 14 changed Vue components compiled; `git diff --check` passed |

The local database server is MySQL 9.5; migration SQL uses MySQL 8-compatible constructs, but the coordinator must apply the established MySQL 8 production guards and ledger checks. Suites overlap; their counts are not an aggregate unique-test total. Required migrations were each applied twice in synthetic schemas to check repeatability. The full frontend production bundle was not rebuilt; existing dependencies were reused and all changed Vue components were compiled directly.
