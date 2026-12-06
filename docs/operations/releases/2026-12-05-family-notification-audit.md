# Family notification audit

The shared scheduler and the separate AuricWell scheduler route school reminder
email by visit setting. There is no payer check in either delivery path. The
shared scheduler previously built its standard reminder plan from only the first
participant. An unavailable SMS-permission lookup could also suppress email.
The shared scheduler now plans school emails for every eligible participant and
continues when SMS permission cannot be checked. The calendar shows scheduled school visits as **Scheduled**
and canceled school visits as **Canceled**. Office visits retain their RSVP
status.

The chart now shows recognized skip reasons saved with a communication. An
email marked skipped did not enter transport. If a historical record has no
recognized reason, inspect the email delivery record and its associated secure
comment job through the approved audit path. A scheduling-only email choice can
allow school notices while excluding secure comment alerts. The screenshots
alone cannot establish why a particular delivery was skipped.

## Release checks

1. Verify the paired frontend and backend. No schema migration or new
   environment variable is required. This release does not replay historic
   notifications or modify historic intake evidence.
2. Under separately authorized, agency-scoped read-only access, run
   `node src/scripts/familyNotificationAudit.mjs AGENCY_ID 14` from `backend`.
   Compare coverage by service setting and payer label on the chart, review
   skip reasons and secure comment outcomes, and check email mode, agency
   notification switches, the routine family email pause, and reminder rules.
   The report counts participants with queue rows and accepted sends. Mailbox
   delivery requires the separate delivery receipt. Payer labels are a proxy
   and cannot establish active coverage. The school classification uses the
   recorded shared-database service location; clinical-only location records
   can appear as unresolved. Standalone AuricWell appointments have a separate
   delivery queue and are outside this report.
3. If investigating earlier missing school notices, compare the participant
   roster with per-recipient reminder rows. Legacy reminder rows may have no
   recipient assignment. Existing future per-recipient schedules may need
   a scoped rebuild after integration. Verify what is already queued or sent
   before requesting a rebuild. Keep missed and skipped delivery history.
4. Check the original intake before activating historical text choices. Staff
   can activate eligible consent for the same recipient and phone from the
   chart. The saved disclosure determines whether it covers one or both
   categories. Earlier records may preserve a checkbox without the phone or
   signed disclosure. The existing consent options in the chart are available
   to record consent for those recipients. Keep any later STOP, category
   opt-out, or recipient-access change in effect.
5. Confirm a new Inner Strength email renders the attached mark in a test
   mailbox. Historical previews keep the HTML saved at the time. An established
   personal portal goes through the usual sign-in and password recovery flow.
