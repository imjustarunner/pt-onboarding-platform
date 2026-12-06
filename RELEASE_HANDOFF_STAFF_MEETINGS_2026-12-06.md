# Staff meeting invitations and in-person time confirmation

Implementation handoff for the separate release chat. **Awaiting the separate release chat. Not deployed.**

Branch: `codex/staff-support-meetings-20261206`.
Base: `origin/main` at `27f06c83a3d62237a0bdf9cb5b642c284029271a`.
The final chat receipt supplies the full feature commit SHA. No main changes, deployment workflows, production reads/writes, real messages, or application impersonation were performed.

## Changes and use

- In **My schedule → choose a time → CPA / Mentorship Meeting → Type**, choose **CPA Meeting** for onboarding/staff support or **Mentorship Meeting** for ongoing support. Only the appropriate CPA/Provider Plus host can lead that paid type; existing authorized scheduling assistance remains available. My Meetings includes booking guidance and the existing rate categories.
- The meeting editor offers an optional **Message with invitation**. It appears in the existing branded invitation email, with escaped HTML. Existing email identities, reply routing, and delivery controls are reused.
- After selecting participants, **Also invite their personal email also** explicitly adds a second invitation copy to that person's stored personal address. Normal work delivery continues. The personal copy names the actual resolved work address and directs the recipient to My Schedule/My Meetings. Both copies use one attendee account and the same private invitation link. Personal choices/messages do not become meeting-type defaults. Invalid, same-address, removed, declined, or notification-disabled destinations are not sent.
- Extra personal copies have an independent durable delivery receipt. Uncertain transport outcomes are held for review rather than automatically resent. This does not queue historical invitations on deployment.
- Authorized schedulers can explicitly select active platform operators, including when helping on someone else's schedule. The same active-account eligibility applies to the live Add attendee flow. Private-meeting access still requires an invitation; schedule visibility alone does not grant admission or host authority.
- **In person** accepts a meeting point/address; reserving a room is optional and separate. The location appears on schedule entries, invitations, meeting details, My Meetings, Google Calendar requests, and calendar attachments.
- Upcoming invited CPA/mentor meetings appear in both participants' My Meetings. Started in-person meetings show **Time to finalize** on the schedule, and a pending-time queue in dashboard My Work/My Meetings.
- **Finalize meeting time** is restricted to the signed-in host. The host checks actual attendees, corrects actual time/minutes, identifies already-covered time, optionally adds shared follow-up notes, reviews, and confirms. No transcript/recording is required. Partial attendee minutes stay partial when the overall meeting length increases.
- Confirmation preserves the original scheduled interval in an append-only finalization record, saves actual attendance and optional encrypted shared notes, and reuses existing claim deduplication, assigned rates, salary coverage, authorization, and payroll-review rules. The host receives their existing Admin Time/Individual Meeting category; eligible attendees receive Support Activity. **The existing unpaid-student-intern exception is preserved.**
- Automatic compensation, completion, and overnight room expiry cannot substitute for host confirmation on pending in-person CPA/mentor meetings. Existing manual logs remain recognized. Repeated confirmation requests do not create another log or another claim. Later corrections use the existing payroll review/correction workflow.
- The confirmation receipt identifies pending payroll synchronization and any failed Google Calendar update. Google updates suppress invitation emails. Existing virtual attendance remains in place.

## Validation

- Backend: `cd backend && node ../frontend/node_modules/vitest/vitest.mjs run --config vitest.staff-meetings.config.js` — **345 tests passed in 22 files; 12 MySQL integration tests skipped in 2 files; zero final failures**.
- Frontend: `cd frontend && node node_modules/vitest/vitest.mjs run --config vitest.staff-meetings.config.js` — **48 tests passed, 8 files; zero final failures/skips**.
- Vite production build, using the existing dependencies and a temporary output directory — passed. Nonfatal warnings: existing mixed static/dynamic imports and large chunks.
- `node --check` across the changed/new backend JavaScript files and `git diff --check` — passed.
- Coverage includes explicit personal-copy selection and delivery suppression, uncertain-send deduplication, invitation messages/locations/ICS, active operator invitations and roster-based joining, host-only confirmation, invitation-token/delegation rejection, actual-time correction and original-time retention, overlap/duplicate handling, unpaid interns, salary/rate rules, upcoming My Meetings, optional notes, and pending time across overnight expiry.
- Intermediate failures were test fixtures that did not yet recognize the new personal-copy query, expanded retry query, or admitted-room video setup. They were corrected and the full final suites passed. Final diff review also caught and removed an unintended meeting-format edit from two supervision payloads before the final frontend rerun/build.
- **Not run:** database-backed/MySQL integration or migration execution (no isolated MySQL test configuration); signed-in browser/live-account testing; actual email/Google transport delivery; full auxiliary static-site/mobile builds. No production credentials or accounts were used to compensate for these skips.

## Release requirements and remaining verification

1. Integrate this branch through the separate release chat and validate it with any other handed-off changes.
2. Apply `database/migrations/1936_staff_meeting_invitations_and_finalization.sql` through the established migration process **before the updated backend workers run**. It creates `meeting_personal_invitation_copies` and `scheduled_meeting_finalizations`, referencing the existing invitation/manual-log tables. It performs no data backfill and has no automatic send trigger. Retain audit/delivery records if a rollback is needed.
3. Release the paired backend/frontend via the established process. No new environment variables, email identities, cloud services, or scheduler jobs are required; the existing meeting invitation worker drains the additional-copy queue.
4. Verify on authorized test accounts: CPA and mentor booking paths; the explicit work/personal copies and work-address explanation; an explicitly invited platform operator joining from the CPA schedule; uninvited private-meeting denial; in-person location without room reservation; both participants' My Meetings; host pending task and confirmation after a previous-day meeting; attendee Support Activity/host assigned-rate review and unpaid-intern exclusion. Confirm Google synchronization and communication receipts through normal authorized access.
5. Existing pay terms must be executed or individually authorized. Missing rates/agreements remain for payroll review; this branch does not authorize rates, approve claims, alter compensation contracts, reset accounts, or correct production appointments.

Temporary checkout, dependency links, and reproducible build artifacts are removed after the branch is pushed and its full SHA verified. The original dirty checkout and unrelated active worktrees remain untouched.
