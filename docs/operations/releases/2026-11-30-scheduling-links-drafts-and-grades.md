# Office reservation links, school calendar cutover and saved bulk work

Implementation branch: `codex/scheduling-links-and-drafts-20261130`. Base: `781fb73da` (current integrated NLU/provider transition release). Record the full feature SHA from this branch and the eventual integrated release SHA separately. This implementation chat does not merge main or deploy production.

The owner requested: link Kimi's office sessions to her existing reservations; remove duplicate school planning calendar entries as real EHR scheduling takes over without harming school capacity; save unfinished bulk work when people leave and return; and display each client's recorded grade beside their school.

## Behavior

- Ordinary in-person office appointment creation and relevant edits automatically attach the uniquely covering, available office reservation to the same appointment. Agenda imports and safe retries also reconcile an existing appointment. Physical office, practice, provider, active reservation, room occupancy and full time coverage are checked. Adjacent hourly reservations in the same room can jointly cover a visit. If future reservations have not been materialized yet, the existing approved standing-reservation workflow is invoked only for the visit's covering hours; no new room is requested or purchased. Gaps, another provider/practice, school/virtual visits, vacant/released holds and ambiguous rooms are not guessed. If a generic office service has no physical building, a single covering authorized reservation can supply it. The service/billing location itself stays intact.
- Attaching uses `room_id` and `office_location_id` with an `appointment_communications` reservation-link audit record, including the parent reservation event IDs and the actual initiating application actor. It **does not set `office_event_id`**: that field belongs to office-origin clinical records and reusing it would manufacture duplicate clinical context. Appointment IDs, times, participants, notes and recurrence remain on the same records. Replacement-offer approvals keep their existing room selection/retry invariant.
- **EHR Transition → select provider → Link existing office reservations** repairs existing eligible office appointments. It checks a bounded window (previous 24 hours through the next 366 days) in batches of 100 with an explicit confirmation request, counts and safe retry. It leaves ambiguous/uncovered/other-workflow-managed visits for review. Each request rechecks actual transition scheduling authorization; the repair cannot act on another practice/provider after a scope change. Existing room links are not overwritten.
- The provider calendar and practice agenda hide all planning copies for a provider/school from its established EHR transition date, including old timed/untimed leftovers and cancellation placeholders. Actual appointments already suppress same-date legacy planning even without a link. Other schools and pre-cutover history remain. **Standing assignments, school slots, capacity totals and historical absence evidence are not deleted or modified**. Canceling a visit continues to retain its standing school place.
- The agenda importer and Bulk scheduler persist unfinished work in encrypted, authenticated server-side drafts. Scope is the current actor, agency, target provider and tool. Source paste, reviewed edits, defaults, recurrence and planner days survive reopen/reload on the same authorized account. Fresh preview and confirmation are required after restore; no preview/continuation tokens or scheduling approval are saved. Edits during a pending save are coalesced into the next revision. Conflicting windows cannot silently overwrite each other. Save status and Save draft are visible, with failed-save/unload warnings. Small close/navigation saves use the existing authenticated fetch adapter's keepalive support. No client data is written to localStorage/sessionStorage.
- Grade comes from `clients.grade`, is normalized using the existing grade display helper, and appears beside school in bulk client choices, matched import rows, planner client buttons and draft headings. No grade is invented when it is missing.

## Migration and release requirements

Apply **1903_scheduling_work_drafts.sql** before enabling the new frontend. This creates one encrypted draft table; there is no bulk client/appointment data migration or destructive cleanup. The existing chat encryption configuration/key ring is reused. Verify configuration through non-secret references/readiness checks; never print keys. Draft storage fails closed if encryption is unavailable.

Release the backend and frontend together through the designated coordinator to `ptonboard-dev/us-west3`, `onboarding-backend` and `onboarding-frontend`. Preserve all previously queued feature migrations, including 1901 and 1902. No dependency installation or extra full builds were needed locally.

## Kimi's existing sessions — requested live repair

This implementation chat has **not modified live appointments**. The owner expressly requested repair of Kimi's scheduled office visits across her applicable practices. After deployment:

1. Resolve Kimi's existing provider account and active practice memberships through the authorized directory; do not guess an account, create another user or impersonate her/the owner.
2. For each applicable practice, use the released EHR Transition button while normally signed in with appointment/transition access, or an already authorized scoped automation identity. The endpoint is `POST /api/auricwell-agenda-import/office-reservations/reconcile` with `{agencyId,providerId,confirm:true,afterId:0}`. Continue using returned `afterId` while `hasMore` is true. The payload does not accept a replacement actor.
3. Verify linked/checked/skipped counts, inspect any ambiguous or unavailable reservations using the normal office interface, and recheck representative office appointments against their real reserved rooms. Check that existing notes/session IDs and recurrence are preserved and no new appointments were created by repair. Repeating the repair should not duplicate links/audits.
4. Record actual actor/Cloud execution identities as applicable, timestamps, aggregate counts and request/audit references without client-identifying details. If no scoped application identity is available, the owner can run the button through normal sign-in; cloud IAM alone must not be used to fabricate an application session. Report the pending repair explicitly until it is executed.

Live acceptance also requires: Mariela can paste/edit, observe **Draft saved**, leave and reopen the same tool/provider, and recover the work with booking disabled until a fresh review; grade is visible next to the correct school; a second window produces a conflict rather than overwriting; the transitioned school calendar has actual visits without planning duplicates; school roster capacity remains the same; both single and adjacent-hour office coverage work. Use synthetic data first. Do not sign clinical notes or submit claims for tests.

Work lost before this release was never persisted by these tools and cannot be recovered by the new draft feature alone. Already-created appointments are separate from unfinished review data; recheck imports to reuse saved appointments rather than blindly booking them again.

## Validation

- **100 focused backend tests**, including **18 native MySQL tests**, passed without skips: room coverage, office/provider/practice boundaries, retry and managed-workflow guards, unchanged clinical context, authorized repair, encrypted at-rest draft roundtrip, actor/provider/tool isolation, ciphertext transplant rejection and concurrent revision protection.
- **39 interface tests** passed: close/reopen recovery, pending edits, failed-save/unload handling, fresh-review requirement, preserved overrides, school/grade display, repair feedback and linked-office status.
- Broader clinical/scheduling suite: **174 passed**, **40 optional database tests skipped** in that separate run. Those optional suites were not claimed as executed; the new native fixture was executed separately on disposable MySQL. Counts overlap with the focused suite and should not be added together.
- JavaScript syntax checks and `git diff --check` passed. Existing dependency directories were reused. Task-owned local test database/worktree are removed after remote commit verification; no production data was used.

Reproduction from repository root, with a disposable local database (never a production proxy):

```sh
SCHEDULING_LINKS_DRAFTS_MYSQL_PORT=3347 frontend/node_modules/.bin/vitest run --config backend/vitest.scheduling-links-drafts.config.js
frontend/node_modules/.bin/vitest run --config frontend/vitest.scheduling-links-drafts.config.js
frontend/node_modules/.bin/vitest run --config backend/vitest.clinical-scheduling-readiness.config.js
```

Rollback: restore the previous verified paired application release. Keep the encrypted draft table and existing data; no table drop or assignment deletion is needed. Valid repaired room links and their original audit records remain on file. Any correction must be explicitly attributed and preserve the original events. No email/text was sent by this implementation chat.
