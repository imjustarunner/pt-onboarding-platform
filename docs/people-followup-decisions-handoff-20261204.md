# People Operations follow-up and decisions

Implemented on `codex/people-follow-up-decisions-20261204`, based on `7c4f39652c6dd73bbc536555147d49431ced4e7a`. This is an implementation handoff to the designated release coordinator. No production deployment, application-data operation, or real email delivery was performed in this task.

## Result

`Follow-up & decisions` opens from Applications, the selected Pre-Hire person, each Onboarding row, and the employee profile. The dialog reads the current company's record when opened. It does not run portal preparation, backfill profile data, decrypt submissions, or generate sign-in links.

The operator chooses a goal, an outcome, and a tone independently. Goals are retain/reengage, obtain a clear decision, and close the process. Available outcomes include check-in, a dated response request, deadline extension, hold, internal-review update, Not selected, offer withdrawal, and employee separation review. Outcomes depend on the recorded lifecycle and reviewed work status. Intern status and elapsed time do not automatically determine a decision.

The record context shows the job, stage, agreement status, start/expiry fields, supervisor, open assigned requirements, outreach/reply dates, and contact history. Suggestions describe the time since the recorded reply or outreach and the selected goal. An absence of recorded activity is not treated as proof of a missed reply. Internal-review messages acknowledge submitted requirements; any explicit closing decision still requires the operator's review.

An optional offer/flexibility field allows specific terms that the operator is willing to propose. The reviewed message includes those terms verbatim, requires a separate authority confirmation, and explains that agreed changes to employment terms need a separate written update. The feature does not amend an agreement, change compensation, or invent incentives.

Private direction can guide conversational wording through the existing sensitive, Vertex-only Gemini transport. Only the selected goal/outcome/tone and the operator's private direction enter that request; candidate identity, signing data, complete notes, and record details do not. Facts, deadlines, and consequences are composed separately from the record. Unavailable or rejected model output falls back to a clearly labeled template. Human edits are supported while the fixed factual/outcome paragraphs must be retained.

## Decisions and delivery

- Saving or generating a draft sends nothing. Confirmation uses the exact saved message, recipient, company sender, current context hash, and required operator acknowledgments.
- Not selected and offer withdrawal reuse the existing Not hired transaction. Documents, signatures, completed work, and completed references are retained. Its existing block on changing global access for a person with another active company affiliation remains in force.
- Recorded work or active employment routes to separation review. This creates a private staff review task and retains the employee notice as a draft. It does not terminate the employee or change access. The reviewer addresses effective date, agreement, recorded work/onboarding time, final pay, applicable notices, access, and client coverage through the employee lifecycle process.
- A response request or extension creates a dated staff review task. Passing that deadline does not trigger automatic withdrawal or separation. The extension is to the response deadline; changing agreement terms remains a separate written process.
- Candidate-authored portal reply timestamps update the context and invalidate stale drafts. External phone contacts and email replies must be logged. Recording a reply completes the previous deadline-review task and pauses no-response escalation. Portal reply detection does not ingest message text or claim universal mailbox coverage.
- Email uses the existing company People Operations sender, Reply-To, unified delivery controls, and branded reference-email frame. Provider acceptance, pending approval, failure, and uncertain delivery are recorded separately from the confirmed decision. Draft IDs provide durable duplicate prevention. Uncertain or still-pending mail blocks a new send until its delivery record is resolved; a retry of the same ID returns its receipt.
- Fresh hiring permission, company boundaries, and company writability are checked server-side. Source context is rechecked under a user-row lock before the decision transaction. Audit events retain the authenticated actor; no automation acts as a human account in this implementation task.

## Release requirements

Apply `database/migrations/1931_people_followup_decisions.sql` through the established migration process before the paired backend/frontend release. It creates three new tables and changes no historical records. Preserve these tables and audit history if rolling application code back.

No additional owner approval is requested for this handoff. The designated coordinator owns integration, migration execution, paired deployment and release verification under the standing release authorization. This implementation chat only implements, validates, commits and pushes the feature branch.

The new `.github/workflows/people-followup.yml` performs backend, frontend and isolated native MySQL 8 acceptance on the feature branch. It contains no deployment, production database, cloud authentication, or real messaging steps. Its remote result must be checked before integration; a remote CI result is not claimed in this local receipt.

## Validation

- 86 backend tests passed, including the existing Not hired and portal-reminder behavior.
- 11 new interface tests passed, including independent goal/outcome/tone, authorized offers, reason/confirmation gates, network retries and late cross-company responses.
- 113 existing hiring-workspace regression tests passed.
- 8 native SQL tests passed against a disposable, network-disabled local MySQL 9.5 instance. They apply the migration twice and exercise source scoping, read-only contract facts, edit/review/send/replay, original Not hired behavior, retained evidence, deadline tasks, replies, recorded work and approved-mail reconciliation. CI pins MySQL 8.0.44 for release compatibility acceptance.
- Full Vite production build passed with an 8 GiB Node heap. Existing large-chunk warnings remain. No dependency or lockfile changes were needed.
- The implemented Vue dialog passed local browser interaction checks for firm retention with offered flexibility, the separate offer-authority acknowledgment, intern closing decisions, employee separation review, dark appearance, and widths of 320, 390, 736 and 1024 pixels. There were no browser script errors or horizontal overflow.

A self-contained local demonstration of the actual Vue dialog is retained outside the temporary checkout at `/Users/mendez/PTOnboardingApp/work/previews/people-followup-implementation-demo.html`. All people, data and actions in that demonstration are fictional and simulated. It has no live application or email connection and is not a production entry point.

After deployment, the owner should test through normal sign-in with a company hiring role: open a person, inspect the current context, generate a retained-candidate draft with an authorized offer, save/edit/review, and check the existing email approval/delivery workflow using an approved test audience. Confirm the signed-agreement and employee separation-review paths before using them for a real decision. Live AI availability and live sender/approval settings were not exercised using a personal or superadministrator session.
