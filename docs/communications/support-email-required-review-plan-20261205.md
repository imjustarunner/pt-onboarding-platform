# Support email review proposal and permission repair

Prepared December 5, 2026 for the release chat.

## Permission repair

The support email delivery service was checking the global user role after the HTTP request had already resolved the working role for a company. A person with an ITSCO Admin or Support role and a global Provider role could reach the reply box and then receive the owner-role denial.

Resolve the role from the ticket's company using the existing access-profile service for email delivery, claims, and assignment candidates. Check current company access for each operation. Honor company downgrades and revoked access. Retain departmental mailbox authorization, existing ownership conflict handling, and explicit shared platform-support grants.

The Access & Permissions overview submitted every displayed toggle, so saving Platform support also submitted company-scoped finance and payroll permissions. Its profile guard rejected the request. Send only changed toggles and allow the platform-support field to reach its existing superadmin-only validation. Company-specific permissions continue through Agency roles & permissions.

This implementation repairs the application paths. Katelyn's actual saved grants and a signed-in claim/reply require verification through her normal account after release.

## Existing AI workflow

The repository already has generated support drafts, encrypted draft/sent review snapshots, daily reviewer feedback, learned reviewer standards, stale-thread checks, delivery tracking, and sender selection. Rachel's saved feedback is represented in supportReviewerStandards.js.

The generated draft is optional. resolveDraftSnapshotForSend can return no draft, and the delivered body can differ from the draft. Capturing a sent reply for review does not require approval before delivery.

## Recommended pilot

Start with mandatory AI review plus Rachel's approval for selected staff, such as Hannah, in explicitly selected agencies. Apply the same agency communication standards to all staff, with review requirements configured per staff member or team.

1. Staff writes or edits the reply and selects Submit for review.
2. The server loads the current ticket, latest inbound message, recipients, sender, and authorized action evidence. The model receives only the context necessary for this reply through the existing approved protected-data processing path.
3. AI checks the actual proposed reply for tone, grammar, relevance, privacy, unsupported commitments, and the current support rules. It returns suggested wording, reasons for changes, and facts that need confirmation.
4. Store the original and proposed wording in encrypted review evidence. Show staff both versions. Questions about facts return to staff for clarification.
5. Rachel receives an in-app review item. She can approve, edit and approve, return for revision, or choose no reply needed. A designated alternate reviewer can cover absences.
6. Approval records the exact body, sender, recipients, attachment references, ticket revision, author, reviewer, and rule version. Staff wording, AI edits, and reviewer edits retain their own attribution.
7. The delivery worker rechecks permissions and the approved content hash immediately before sending. New inbound activity or changes to body, recipients, sender, attachments, or relevant action evidence invalidate approval.
8. Queue delivery once using the existing idempotency mechanism. Show Awaiting review, Approved, Queued, Sending, Sent, or Failed truthfully. Sent requires transport confirmation.

After a reviewed pilot, enable AI review with staff confirmation for consistently routine replies, retaining reviewer approval for sensitive topics, uncertain facts, complaints, policy exceptions, and selected staff.

## Examples using fictional details

| Staff draft | Suggested reply and required evidence |
| --- | --- |
| “I deleted the missed appointment. I left the session so let me know if you need anything.” | If records confirm the deletion, “Hi Avery, I removed the duplicate missed-appointment entry for December 4. The completed session remains on the calendar. Thank you for flagging this.” If the record is unclear, ask staff to verify which entry should be removed before approving the reply. |
| “You need to do the enrollment packet again.” | “Hi Avery, thank you for checking. We are reviewing the enrollment information already on file and will confirm whether anything else is needed.” Use this wording only when the review has actually started. Otherwise require the staff member to check the existing enrollment first. |
| “We told everyone you are out.” | Use that statement only with recipient and delivery evidence. If notification is pending, “I can help notify the school and affected families. Please confirm the dates you will be unavailable.” |
| “That is not our problem. Contact your therapist.” | “Hi Avery, your provider can help with changes to your session. Would you like our support team to help connect you?” Confirm the recipient relationship and contact workflow before offering a handoff. |

AI improves wording and identifies missing evidence. Staff completes operational actions through their normal workflows. The model cannot establish that an appointment was deleted, a parent was contacted, or coverage was verified.

## Enforce before delivery

Place the mandatory check in sendSupportTicketEmailReply and recheck it in the delivery worker, covering Ticket Desk, official answers, shared inbox replies, retry paths, and queued sends. Internal notes have their own handling.

Inventory external sending too. If staff can reply directly from Gmail or another mail client, application interception alone cannot cover every response. To make coverage complete, choose either a managed mail routing hold integrated with approval or require the support shared addresses to send through the application. Imported Sent mail can provide audit evidence after delivery, but cannot recover an already delivered message.

For protected content, confirm that the chosen AI service and deployment are within the existing approved agreement and retention settings before enabling the pilot. Exclude unnecessary client details from prompts and notifications. Email alerts should link to the protected review screen.

## Implementation phases and release checks

1. Inventory every support sender and delivery entry point, including Gmail, aliases, automation, queued mail, retries, and mobile.
2. Add agency/staff review-mode configuration and encrypted pending review records using the established review storage and notification patterns.
3. Add the server review gate, staff comparison screen, Rachel's approval queue, revision/hash checks, and worker revalidation.
4. Test required approval from every entry point, missing/revoked reviewer access, new inbound mail, changed recipients, duplicate submits, delivery failures, and AI outages. Hold unreviewed sends when AI or reviewer approval is required.
5. Enable the pilot only after the release chat verifies configuration and the owner confirms reviewer assignments. Compare Rachel's acceptance/edit rate and delivery time before changing the review mode.

The permission repair needs paired backend/frontend release and no migration. Mandatory AI review and reviewer approval are a proposal for a subsequent implementation. That work needs review-mode configuration, pending-review schema changes, UI, and delivery-gate tests.
