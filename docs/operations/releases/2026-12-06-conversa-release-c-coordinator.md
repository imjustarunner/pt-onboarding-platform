# Conversa Release C coordinator review

Release C is prepared on `codex/conversa-release-c-20261206`. Production promotion is held pending required normal staff account acceptance and staged-candidate verification. This document does not assert deployment, live synthetic delivery, or production Notifyre recovery.

## Sources and preserved release

The serving Release B backend and frontend were independently confirmed at `03299116e69b380a3008a4276c04ae3a2a3f0540`, each with 100% traffic. Published remote main is `6ec397c867e5d0326848c01690bf4c24c7d20f39`. The unrelated local main checkout is ahead and dirty; none of that work was integrated.

Merge `94f93715189cf4d7e6da3b56db0c4c75e6d0f1df` integrates published Package 07 handoff `a1a971d7761e7cc4cea1a72f3436d3a2db7d5fec`, whose application is `d01ab8e365297b6d0b50babb27ede95327b1fd8b`. It already contains Packages 04/05 application `357d8d95f516c4246b28cc57ee6e9755cb97a063` and handoff `35846df56b19ffaf5a736c9d9384f2f0dbd46c7a`. No constituent cherry-picks were replayed. Release B, Package 01 and actionable-note commit `d3ef5b7c43279f60b1941ba98a87fa12972a4458` are ancestors of the merge.

## Independent queue finding and bounded correction

At 2026-12-07 04:27:19 UTC, the read-only production execution `private-paper-packet-scan-52rxr` found four aged internal rows, IDs 120, 121, 123 and 124, in agency 450. They had JSON-null `attachments`, zero eligibility under the permanent attachment filter, and no queue dispatch transition. The sender creates that representation for text-only messages; the filter requires an absent attachment field or an array. Both serving B and the integrated C candidate contain the mismatch. It is inherited from the Package 01 attachment-queue boundary, rather than newly introduced by Packages 04/05/07. The independent QA window/build cannot be attributed from the report alone.

A real MySQL regression failed with the uncorrected writer. The correction normalizes **new internal enqueues only** from `attachments: null` to an empty array. It leaves the filter, historical rows and original audit evidence unchanged. Eight native queue cases pass, including concurrent conditional claims, completed-row non-reclaim, malformed/legacy attachment holds and retention of raw historical null rows. These establish queue claim behavior, not live recipient delivery.

The four production rows were neither changed nor dispatched. Their senders must review them through normal owner Undo/recovery before choosing any replacement send. Do not automatically replay them, cancel them for the owner, infer delivery from `queued`, or delete their evidence. Two secure deliveries completed after B deployment, but a new authorized text-only internal delivery still requires normal signed-in acceptance. Nineteen background live-build authority warnings were observed between 02:58:33 and 04:26:17 UTC; those warnings alone do not establish a stopped Hub worker. There were no eligible due Hub rows at the read-only snapshot.

## Required acceptance before promotion

The owner narrowed acceptance to the two bounded signed-in scenarios; the broader independent evaluation is not a promotion prerequisite. Existing owner-reserved QA identities 1433 (provider) and 1434 (support) have retained normal-login credentials and server-owned qa_automation attribution. No human/Superadmin application identity was assumed, no credential was fabricated, and no permission was expanded. On serving B and then the exact staged C revision, record the build/revision and test time; submit one uniquely labeled authorized synthetic internal message and verify one recipient copy; refresh and observe no duplicate; switch between two permitted organizations and verify the selected tenant, feature availability and scoped message list. Do not use real client content. C's 53 organization/access/lifecycle component checks and 28 additional feature-gating checks passed; executions overlap. No organization defect reproduced there, but these do not replace normal account tests.

The final registered backend selection passed 644 tests (636 package checks plus eight focused queue cases), and the frontend selection passed 387, with zero final failures or skips. All 33 initially gated backend cases were rerun with the owned MySQL socket enabled. Clinical preservation passed 210 backend and 195 frontend checks; the nine initially gated clinical cases passed separately on isolated MySQL. Seven native Notifyre cases passed: early signed callback, fresh-process recovery, concurrent workers/replays, exact scope/case/recipient, ambiguity review, opaque historical receipt retention and transactional rollback/recovery. The complete frontend production build and public-site packaging passed after restoring the sparse checkout's tracked assets and scripts. No real email, SMS, or provider send was performed by the coordinator. Original failing regression and setup evidence remain in `artifacts/conversa-release-c-20261206/` in the coordinator workspace.

## Schema, intake and recovery

Apply only these exact files in order, after baseline staff acceptance and verified rollback preparation, and before staging new backend readers or callback handling. Staged C account acceptance must then pass before production traffic promotion:

| File | SHA-256 |
| --- | --- |
| `1942_conversa_email_work_review.sql` | `78f7263f043fd109e9f2c2170853e5646d06ad4e4216ed036aa225094c165ed0` |
| `1943_conversa_routing_provenance.sql` | `3c9c3b9444c6bcc1a02493759a2f33e1a2aab4391c17b8eadbb508310f3721ed` |
| `1944_conversa_personal_read_positions.sql` | `dba38702ed4076bbd80353441e4c12ed94d6379425a3932e11b18a08d2753bd8` |
| `1945_notifyre_delivery_reconciliation.sql` | `e44dbe3e11838cb0e90e8229ad71e83c362ce48638c1e8672d5c2695f869b02b` |

The clean and partially applied disposable MySQL rehearsals used the actual CLI with individual `--migration=1942` through `1945` selections. Both read positions physically exist after recovery; new journal primary/pending/identity indexes match; an existing synthetic read row survives; successful 1945 is not replayed by a second invocation. Six new work/read tables, one Notifyre journal, and six additions to existing tables are described in the coordinator's exact physical manifest. These are rehearsals, not production migration receipts. Do not use an unrestricted migrator, `--force`, blanket baseline, or `--unlog` in production. Preserve any failed receipt and inspect drift before reconciling only the affected file.

Production inspection confirmed original successful 1939/1940 and clinical049 ledger entries, three registry objects, both permanent capture triggers, 410 saved email drafts, importer=true and projection worker=false. Migration 1941 has no ledger, capture table or projection triggers. Keep it unapplied and retain read-time synchronization. Preserve all previous schema and independently released features.

No broad communication outage is planned. Incoming mail/SMS remains accepted through existing durable intake. Old-revision Notifyre callbacks remain pre-cutover exposures; record the exact revision boundary and traffic overlap. New-handler callbacks must commit their journal before acknowledgment. Outbound unrelated traffic continues. Aged and uncertain rows remain preserved, with no automatic resend. Uploads retain Package 01 authenticated ownership/registry controls and all historical attachments. Keep the staff-preserved drafts/original files available across refreshes.

Before routing callbacks to C, verify 1945's physical shape and ordinary SELECT/INSERT/UPDATE privileges. Confirm both registered aliases reach the handler and at least one job-enabled serving instance runs the 15-second reconciler. Inspect pending age, attempt progression, review/disposition counts and worker errors. Recovery drains journal evidence only; it does not call a carrier. Old hash-only receipts cannot reconstruct historical outcomes. Production operational recovery is not yet verified.

## Rollback boundary and open limits

Retain additive 1942–1945 schema, accepted intake, send intents, review/routing journals, read epochs and attachment registry during containment. The first containment is a verified C revision with `CONVERSA_EMAIL_WORK_WRITE_HOLD=true`: elective email-work changes return 503 while guarded reads/drafts remain available. The native hold case passed without mutating email/review journals. Keep the corrected Notifyre reconciler operational and preserve its pending rows.

Do not assume B is a generally compatible binary rollback after C starts writing new restricted routing or ordered-read state. An equally guarded fallback image and its scoped-account behavior must be verified before production changes. Returning to B would also restore the text-only queue writer defect and stop draining the 1945 journal. No database snapshot rollback, historical attachment deletion or uncertain delivery replay is authorized. A broader outage still requires owner approval.

Keep explicitly open: current shared-family chart export, historical delivery impact, production performance/serving timings, real handset delivery, the unknown-build organization QA report, normal staff acceptance, staged image/readiness verification, production journal-worker health and the prior optional Narriva preview follow-up. Training courses remain unpublished and unassigned by the coordinator. No production preference, clinical record or historical claim was corrected in this preparation.

## Original CI evidence and fixture corrections

The first draft-PR run at application source `a4756a5c903672f5a30a1f7a6a8cd61180b53ee3` finished all 24 workflows; 11 workflows contained 13 failed jobs. Original logs and run/job references remain in the coordinator artifacts. The failures resolved to eight test/configuration files: missing startup-policy and table-write dependencies in isolated harnesses, unconfigured read epochs, an incomplete inbox fixture/audit provenance, an unbound dynamic import of the actual attachment guard in a handler VM, an obsolete implicit secure-read fixture, a missing frontend test alias, and a mobile cache assertion predating current-access revalidation. Runtime code was not changed by these CI repairs.

The corresponding 66 backend fixture checks, 37 secure-subject MySQL checks, 241 client-workspace checks and 14 mobile checks passed locally without final failures/skips. The mobile reopen tests explicitly require the current authorization response before displaying the body and require a revoked-access response to leave it hidden. The native badge fixture retains the original expected counts and now supplies exact sent-notice audit evidence, including the original subject and RFC message identity. These changes retain the production privacy/readiness assertions rather than bypassing them. Fresh CI must still pass.

The remaining native policy assertion was updated to recognize the actual authenticated automation-evidence predicate and retain human-correspondence ordering ahead of assignment notices; seven native policy tests passed. A single non-sensitive readiness event is emitted only after the new Notifyre worker completes its first successful reconciliation tick. This directly supports the requested serving-worker verification; it exports only build, revision and processed count, never message content, recipient identity or secrets. A failed tick does not emit readiness.
