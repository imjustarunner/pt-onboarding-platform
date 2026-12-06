# Conversa Package 03A release handoff

Integrated and validated on `codex/conversa-package-03a-20261206`. The coordinator owns promotion and deployment. Application commit `918c162a6085d6a6f883fdf6126c7b79d5e1a544` contains 27 files. Review its first-parent diff from `c95064826b089ede984f8e566ba37508cc0e169f`.

## Reconciliation

| Reference | Commit |
| --- | --- |
| Released family-reply direct-parent and provider visibility corrections | `e3f66e4c77af9e5dd10b54d84220f02ca860feef` |
| Package 02 application | `8fa5a675267a04cf6ca0b6870827ee1868cb2420` |
| Package 02 published handoff and first parent of reconciliation | `b6800701becd100c6e6e725467b1c4cbf37a242a` |
| Coordinator's Package 01 attachment cutover application | `1419d578572ae5a39299ea4881f965d974185d2c` |
| Observed origin/main and second parent of reconciliation | `e7472bc075838eb8c99da3f7e438ff9874622031` |

All four application/handoff histories are ancestors of the feature commit. The isolated branch merged the published release history before applying the original patch. The release working copy and the owner's primary checkout were left available to their owners. The coordinator's saved first-cutover receipt identifies 1419d5785 on both services at 23:02:11 UTC on December 6. Its verification file records successful public version and readiness checks. Final operational closeout belongs to the coordinator.

The reviewer archive SHA-256 is `25354484b8f707c33c033ee2d6db83df5879fdaf501a0457b57edda0ef2f0a2e`. All 23 offline preimages passed. Fourteen matched the reconciled checkout, including expected absent files. The integration applied checked Git hunks to actual source. The five Package 02 overlaps are both Hub/Unified controllers, both Hub/Unified services, and MessagesHubShell. Package 02's collection, principal, private-mailbox, search, batch and query optimizations remain in the parent. Package 01's exclusion runs in both the queue scan and the atomic claim. The bootstrap, maintenance gate, attachment registry, legacy draft recovery and family reply router have no Package 03A implementation edits.

## Delivery semantics and adaptations

- A scoped outbound message log with unknown status precedes carrier I/O. Accepted, explicitly refused, pre-dispatch denied and uncertain results have separate outcomes. A single retry applies only to the local outcome write. Conditional SQL preserves historical metadata, limits writes by tenant, actor and direction, and compares existing provider identifiers byte-for-byte. Local replay preserves subsequent callback status.
- The installed Vonage SDK throws typed errors for complete and partial refusals. The integration classifies the returned segments, checks the reported count and preserves a known partial receipt as evidence. The Notifyre wrapper requires a usable string identifier and valid recipient-list shape. A malformed result produces review language.
- The worker conditionally completes a claimed row. An interrupted claim or a review-required finalization produces a terminal owner receipt. Only current, authorized agency scopes see new review entries. The query selects ID, channel, agency and scheduled time. The interface gives the queue reference and offers no undo or retry on that row. Original secure payloads stay sealed.
- Accepted replies recheck current conversation access after carrier I/O and before hydrating or marking history read. A signed-in regression exposed the need for this check. On denial, the response contains only the author's limited send receipt. Both inbox readers distinguish acceptance, confirmed delivery and unknown history. A local refresh failure leaves the carrier receipt intact.
- SMS replies project their exact thread. They no longer scan the agency's calls and voicemail a second time. Email read-through and existing assignment, family/school, support and privacy policies remain in force.

## Validation on the feature

| Check | Result |
| --- | --- |
| Node 22.16.0 native SMS and prior Package 02 tests | 42/42 and 35/35 |
| Combined backend, MySQL 8.0 | 4,724 passed, with 46 initially gated. The 43 attachment/registry, email-work and school-transition cases and 3 fixed-socket meeting cases passed in isolated follow-ups. The separately expanded attendance suite passed 12/12, including two additional typed review cases. |
| Frontend regressions | 157/157 Conversa and 661/661 four-handoff checks. Suites overlap. |
| Full production-mode frontend build | Passed, including post-build application and website assets. Backend uses Node source directly. |
| Normal signed-in Chrome | 11/11 delivery journeys and 31/31 Package 02 compatibility checks. Both composers submitted a synthetic SMS. Fresh login, revocation, reload, refused/uncertain/accepted results, queue ownership, private mail and a linked school reader were exercised. |
| Real model/service and authenticated synthetic callback | Native MySQL tested concurrent replay, conflicting receipt, JSON/null, tenant and actor guards, case sensitivity and callback preservation. An actual INSERT failure prevented the carrier call. A signed synthetic Notifyre callback and duplicate preserved confirmed delivery through local replay. |
| Reply timing | Same local schema and synthetic carrier, 60 measured replies after warm-up per revision. Baseline median/p95 53.23/57.79 ms. Integrated 55.45/61.01 ms. Instrumented pool execute calls increased from 72 to 82 per median reply including the extra authorization read. Call-history reads went from 2 to 0. A shorter 15-reply run had a 147.36 ms integrated p95. Measure production-volume latency during promotion. |

The fixture uses synthetic users, data and permission evidence. Carrier acceptance came from a controlled transport. No real notifications, phones, human sessions, production data corrections or live delivery tests were used. Initial Node 22.12 SQLite compatibility failures, the pre-fix browser case, and fixture corrections are recorded in the validation archive. No source, schema or production migration was deployed here.

## Rollout and recovery

1. Confirm the current Package 01 receipt and reconcile any later main or coordinator-only source with these pinned commits. Package 03A depends on the Package 02 current-resource authorization gates. Release the combined dependency tree or independently verify an equivalent integration.
2. Read the target's migration ledger and schema before enabling writers. Confirm migration 1642 or equivalent, `message_logs.delivery_status` accepting unknown, JSON metadata, the 64-character canonical receipt column, indexed SMS thread identity and the existing queue statuses. No new migration, dependency, credential, IAM grant or runtime flag is required. Keep current attachment-maintenance controls in their coordinator-selected state.
3. Coordinate backend/frontend promotion and queue worker turnover. Avoid dispatch by an older worker during cutover. Smoke-check a scoped read, review receipt, queue filters and remote readiness using the normal release process. Confirm the P01 attachment hold in both scan and claim. Keep encrypted and historical queue rows recoverable through existing owner workflows.
4. Monitor accepted-but-unrecorded and uncertain responses, terminal queue review rows, callback availability, unexpected duplicate submissions, authorization failures and reply latency. Review a receipt through an authorized workflow with its original actor, queue ID, attempt ID and timestamp. A carrier ID may corroborate an attempt. Preserve all original events and seek scoped investigation when evidence is inconclusive. Never replay unknown rows, held attachments, letters or historical messages automatically.
5. If rollback becomes necessary, pause affected dispatch through the coordinator's established controls and preserve evidence. An older writer can describe an accepted send as failed. Prefer containment and a verified forward correction. A code rollback does not undo external delivery.

## Remaining findings

F14 remains partial. Independent POSTs can create distinct attempts. A crash between external acceptance and local recording can leave an unknown record. A signed delivery callback received before the canonical ID was bound returned 200 in the disposable test. Its replay was recognized as a duplicate, and the local row remained carrier-accepted. This requires provider reconciliation. F12 and F17 remain open for email read-path synchronization and durable projection. F19 remains open for inbound disposition and unknown-sender recovery. Other F01–F19 and N1–N4 dispositions carry forward. N1/N2 remain in ancestry and regression coverage. Package 03B, retrospective corrections, real handset delivery and production-scale timing remain outstanding.

The independent reviewer package contains the exact application patch, line and file references, changed source, fixture drivers, per-case evidence and reconstruction instructions.
