# Release C independent retest supplement

This corrects privacy blockers found while preparing Release C. It is not a deployment receipt. Production still serves Release B `03299116e69b380a3008a4276c04ae3a2a3f0540`. Candidate `8fab87109fdf26ad80667cc636fd9f171ee2b32b` reached main and passed its required validations, but its zero-traffic previews were retired before promotion after the owner supplied the exact-build Release B retest. Its images, successful and failed evidence, migration receipts and original commits are retained.

The replacement branch is `codex/conversa-release-c-retest-20261207`. It retains Packages 04, 05 and 07, actionable clinical note signing, clinical 049 and all prior release ancestry. Only frontend composers and their regression coverage change in this supplement. No migration, permission, authentication architecture, email-suppression policy or global unread scope changes are introduced.

## Confirmed privacy failures and correction

Actual component regressions reproduced delayed attachment results entering a different recipient's current composer, outgoing text/files remaining across actor or organization changes, and a delayed native thread lookup replacing the send target underneath a newer recipient header. A plain, normally timed Avery-to-Cameron text switch in the first staged candidate did not reproduce the reported body spill; that narrower result does not clear the broader privacy gate.

Hub and My Messages share `MessagesHubShell`. Its private draft owner now captures the actor, role, scoped permission context, agency, recipient, client, channel and secure subject. Navigation saves under that original owner before clearing or restoring another draft. Uploads and thread lookups retain their original context and cannot append to another current composer. An already accepted stale upload is not deleted or sent to a replacement recipient. Team Chat and embedded chat clear text/files synchronously when their actor, thread or reply scope changes. Delayed upload and send callbacks cannot overwrite a newer composer. Native thread lookups have an independent selection guard, and the previous send target is removed while another recipient is opening.

The initial actual-component runs retained six failing Hub cases, five failing Team Chat cases, three failing embedded cases and two additional native-thread binding failures. Corrected coverage includes delayed responses, rapid A/B/A changes, actor and organization changes, secure subjects and reply parents, attachments, unmount and remount/refresh. Existing ordered-read, attachment authorization and global unread regressions remain required. Final image browser acceptance is still required after this source correction; earlier acceptance at `8fab871…` is not final-candidate evidence.

Unsent ordinary chat drafts remain local to their current component lifetime. This change does not add plaintext browser persistence, a new server draft service or per-tab authentication. Hub drafts can be restored to their proper owner while that view remains mounted. Durable draft recovery across refresh and full view changes remains a separately documented limitation; emptying a refreshed composer must never restore another account's or recipient's draft.

## Retest dispositions

| Finding | Current disposition |
| --- | --- |
| RB-D01 — new Hub direct message stays queued | The earlier candidate normalized new text-only null attachments. Normal staged QA submission 129 became sent three seconds after its scheduled time, with one native message and one recipient copy after refresh. Recheck once against the final candidate; do not resend 129. |
| RB-D02 — historical queued messages | Preserve the original four held rows and every later uncertain item. No sweep, release, deletion or automatic resend. Owner recovery remains separate. |
| RB-D03 — requests to companies without Conversa | Noncritical request/feature-gating finding remains open for final and independent verification. Do not reduce global unread counts to the selected company as a workaround. |
| RB-D04 — startup/list latency | Production performance verification remains open. Local Package 07 timing is not a production timing claim. |
| RB-D05 — disabled-product error banners | Retain tenant authorization and non-disclosure. Verify exact Juniper/Maple routes; disabled-product presentation remains independently reviewable. |
| RB-D06 — organization return keeps another company selected | The earlier candidate corrected the router default and passed rapid authorized switching, settings, account replacement and one Maple-to-ITSCOLLC Plotline return. The exact Juniper → Maple → ITSCOLLC and direct Plotline return paths are required on the final candidate. |
| RB-D07 — offline timeline error persists | Reconnect presentation remains open for independent post-release verification; no automatic message retry is introduced. |
| RB-D08 — drafts disappear | Recipient isolation is corrected and Hub drafts retain their proper owner within a mounted view. Durable cross-view/refresh persistence remains open as described above. |
| RB-D09 — draft appears for another recipient | Privacy-critical gate. Reproduced scope/attachment/thread-binding failures are corrected in source. Promotion remains held until the final staged browser matrix passes. |
| RB-D10 — unread totals rise on read | Preserve Package 05 ordered-read semantics and global counts across all authorized Conversa-enabled organizations. Independent exact-message count verification remains open; do not infer a defect from concurrent unrelated arrivals. |
| RB-D11 — four incoming emails absent | No matching native conversation, ticket mail, ticket or transport-history record was found in the approved subject/time cohort. The inbound worker recorded 42 ticks and no scheduler/configuration errors during the reported window. Three reported sends match the existing deliberate `testing@…` exclusion; actual receiving-side delivery/labels remain unverified. The fourth requires separate header correlation. Sender-side Gmail IDs are not assumed to be receiving-mailbox IDs. No reingestion, resend, label or route change was performed. |

The ordinary private diagnostic job lacks the configured mailbox credential. No human mailbox, copied session or exported credential was used to bypass that limitation. The owner was asked for the four Internet Message-ID headers and receiving-side processing evidence. The database trace is operational metadata only; it does not prove that a message reached the transport mailbox or was ignored there.

## Cutover and recovery requirements

Migrations 1942–1945 already applied once in `private-paper-packet-scan-5kkxs` and passed physical/ledger verification. All further checks are verify-only. Migration 1941 must remain absent, with its projection worker disabled and the existing read-time synchronization retained. Keep 1939 capture/registry protections, 1940, clinical 049, training importer configuration and the original failed-CI evidence.

Rebuild only changed frontend output. Reuse an existing backend or scanner image only after proving its complete relevant runtime input fingerprint unchanged, and identify that reuse explicitly in the receipt. Preserve image/source identities, configuration and actual Cloud IAM attribution. Stage the final paired source and its narrow email-work containment configuration without traffic, repeat the required synthetic privacy/organization/internal-delivery checks, then follow main validation, backend promotion, old-worker retirement, scanner verification, paired frontend promotion and the fixed health window.

Intake and unrelated delivery continue. Accepted events and pending delivery journals remain durable. Historical attachments and queues are not deleted, and uncertain delivery is never retried automatically. A broad communications outage requires the owner's approval. Retain the additive schema and corrected journal worker during containment; do not revert to an older frontend with the known draft defect or to a backend that cannot drain the new journal.

Keep the current shared-family chart export limitation, historical delivery impact, real handset delivery, production serving performance and the broader independent evaluation explicitly open. Training courses remain unpublished and unassigned by this release work.
