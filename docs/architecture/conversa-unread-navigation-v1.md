# Conversa unread and navigation contract, version 1

This document specifies the Package 05 global unread reader, its personal read predicates, and notification destinations. It complements the bounded read-receipt and personal archive implementation. It does not declare a production release ready.

## One global unread authority

`GET /api/communications/unread-summary` supplies every desktop Messages navigation badge and the Hub's All badge. The count is the number of unread conversations visible to the signed-in actor across their currently authorized organizations. It is independent of the currently selected organization, the open channel, the selected folder, pagination, and the number of conversations loaded into the browser.

The frontend `communicationsCounts` store is the sole writer. `unreadMessagesCount` is exposed as a read-only computed value. The Hub's local attention summary is still useful for scoped folder and channel counters, but it cannot overwrite the global count. Pending deliveries, work ownership, shared response obligations, ticket status, and review notices remain separate counters.

The organization breadth is global; the correspondence eligibility remains the existing personal Hub inbox policy. Management's broader email oversight view does not automatically make every accessible agency email a personal unread obligation. Optional management review and email work status remain separate from this badge.

Example complete response, using synthetic counts:

```json
{
  "version": 1,
  "scope": "all_authorized_organizations",
  "unit": "unread_conversations",
  "status": "complete",
  "unread": 7,
  "unreadByChannel": { "email": 2, "internal": 3, "secure": 2 },
  "observedAt": "2026-12-07T00:00:00.000Z"
}
```

The client requires this exact version, scope, unit and complete status. All counts must be nonnegative safe integers and the channel sum must equal `unread`. A response with a different contract is unavailable until the client supports it; it must not be interpreted as zero.

If an authorized component cannot be read, the endpoint returns `status: "partial"`, `unread: null`, and `unreadByChannel: null`. No successfully read agency subtotal is presented as a global result. A previously confirmed count can remain visible with a question mark and an explicit stale tooltip. Before the first successful read, failure displays `?`, and initial loading does not display a successful zero. A current authorization failure clears the previous cached count.

`observedAt` is the time the aggregate attempt completed. The endpoint is not a single database transaction spanning every organization. Concurrent incoming messages can cause a subsequent complete refresh to differ; switching folders alone cannot replace the global aggregate with a scoped value.

## Authorization and deduplication

The server enumerates organizations for the authenticated actor. Client-supplied `userId`, organization lists, or scope query strings do not select this endpoint's actor or breadth. Every email organization is read through the current communication principal and existing resource/mailbox policy. Private mailboxes, current assignments, group membership, and Package 04 unknown-sender restrictions still apply.

The email reader includes agency-null global resources in one organization partition. If that first organization is revoked between enumeration and reading, the global partition is retried in a surviving authorized organization and replaces its earlier scoped result. It is not added twice. Organization denial contributes no data; a storage or timeout failure makes the aggregate partial.

The chat reader runs once over the actor's current authorized thread set. It does not sum copies of company-event conversations from multiple organizations. Existing single-agency endpoints partition global events explicitly through `includeGlobal`, including excluding those events from later partitions even if the event also carries that organization's ID.

Signed preview and demo sessions retain their agency ceiling. They exclude global/cross-agency resources and cannot widen their scope through an ordinary selected agency or query parameter.

The store's request identity includes the actor, role, login session and signed demo identity. Ordinary selected-agency changes do not reset or rescope the global number. An account or role change invalidates old in-flight responses and clears the previously cached count. A fresh post-mutation request also supersedes an older pending count request.

## Personal read semantics

There are three independent questions:

| Question | Authority |
| --- | --- |
| Has this person read this correspondence? | Per-user read positions and explicit personal receipts |
| Who owns the work, and does it need a response? | Existing canonical email/ticket ownership and work state |
| Has an optional informational notice been reviewed? | Notice/review state and filters |

Claiming or resolving an email thread does not make it read for all viewers. A group email's personal unread state is independent of whether its ticket is unclaimed, claimed or resolved. Canonical email-ticket conversations use `support_ticket_reads` and support-ticket message IDs. Native correspondence uses `communication_conversation_reads` and communication-message IDs. These ID spaces must never be copied into one another without the existing canonical mapping.

For native email and canonical email tickets, a non-null `last_read_message_id` is authoritative. A message with a larger ID remains unread even if both rows share a second-level timestamp. Historical rows whose new position is null retain their timestamp behavior until a bounded position is written. The migration must not guess positions or mark historical correspondence read.

Ordinary chat unread uses the same `chatUnreadPredicate` in global counts, the Hub feed, thread lists, reply counts, mention flags and subject counts. An incoming message is unread when it is beyond the viewer's watermark and has no personal view receipt. Explicit forced unread overrides an old individual view receipt only beyond the deliberately rewound position. Other viewers' receipts do not affect the actor's state. Each caller also retains its authorization, family visibility and personal deletion filters.

Secure audit events are not personal read positions. In the inherited implementation, `recordSecureThreadOpen` emits `message_opened` audit events during body retrieval, including non-marking background reads. Treating those events as personal read acknowledgments would silently clear unread during passive refresh. Subject counts therefore use the same explicit personal receipt predicate as the other count readers while preserving the separate audit history.

Hydrated SMS backed by `message_logs` uses its own nullable `last_read_sms_message_id`, derived from the actual returned inbound log IDs. Its legacy timestamp fallback remains only while that position is null. Native or synthetic SMS that is stored as communication messages keeps the corresponding communication-message position; the two ID spaces are never interchangeable. The separate SMS read-state tests exercise same-second arrivals and the model's bounded writer.

## Rendered-body receipts and explicit unread

The server captures the actor's read epoch before retrieving a body. Chat responses expose `X-Conversa-Read-Epoch`; conversation and Hub timeline responses include `readEpoch`. Explicit Mark unread increments that actor's epoch in a transaction. An earlier reader acknowledgment with a different epoch returns `readAcknowledged: false` and does not change personal state. The frontend must not retry an old body with the newer epoch from that rejection.

| Reader | Receipt position |
| --- | --- |
| Ordinary internal chat | `lastReadMessageId` and `observedReadEpoch`, bounded by returned messages |
| Selected secure subject | Exact `messageIds` and `observedReadEpoch` to `/chat/threads/:threadId/read-messages` |
| Mobile visible or revealed chat messages | Exact `messageIds` and `observedReadEpoch` to the scoped `/messages/chat/:threadId/viewed` route |
| Native correspondence body | Conversation PATCH with `markRead`, returned `messageId`, and `observedReadEpoch` |
| Canonical ticket projection body | The same PATCH with mapped `ticketMessageId`; canonical ticket state remains authoritative |
| Hydrated SMS body | The same PATCH with returned inbound `smsMessageLogId` |

The shared frontend `conversationBodyReadReceipt` helper derives these positions from the received body, excludes cancelled/preparing messages, and returns no receipt for a missing epoch or empty body. The main Hub and unified email readers fetch with `markRead: 0`, render the current authorized response, and only acknowledge after the next render while the tab is focused and visible. A lost GET, closed reader, superseded selection, changed actor, or stale epoch must not clear unread. Receipts do not delay body display, and the UI requires the server's explicit successful acknowledgment before removing unread state.

The embedded event `MessageThread` reader and the school Messages panel also pass
the observed epoch for bounded chat reads. An event section hidden by its parent
does not acknowledge a body. Event polling and send-triggered refreshes do not
create read receipts; a send does not prove other incoming messages were read.
The school panel waits for the selected message body to render and does not read
it after the user has switched to the email tab. PlatformChatDrawer delegates to
the updated Hub/Workspace readers instead of maintaining another read writer.

Secure subject summaries, audit-open events, hidden mobile secure bodies, and passive Hub refreshes do not create personal read receipts. The selected secure subject acknowledges only its returned roots/replies, leaving unopened subjects and other viewers unchanged. Multi-request subject opens use the oldest observed epoch. Notification opens retain the same rule; loading the subject list must finish rendering before any selected body is acknowledged.

The exact-message receipt service performs current thread and guardian/client disclosure checks before acquiring the epoch transaction connection. Inside that transaction it locks and checks the persisted participant/role and validates the immutable per-message audience on the same connection. It does not call pool-based authorizers while holding a pool connection, return message bodies, or expose secure Pulse analytics. This is a personal receipt boundary, not a new disclosure permission.

## Refresh after successful mutations

The API success interceptor emits a content-free `pt:conversa-read-state` browser event for confirmed read/unread/view/archive mutations and detail reads that actually permit marking. The store debounces those events and rereads the global endpoint. It does not subtract a guessed number or set the count to zero.

Background detail requests with `markRead: 0` or `markRead: false`, failed mutations, work-only resolution changes, and the count endpoint itself do not emit a read invalidation. Responses from a previous login identity are ignored. Individual view receipts report `recordedViews`; a successful duplicate receipt with zero new views does not trigger a fresh aggregate scan. The store unregisters its event listener when disposed.

The standalone mobile Messages surface uses its existing quick-view API and local count reader, not the desktop Pinia count store. Its list SQL shares the personal read predicate, and its own mutation/reload flow remains responsible for refreshing the mobile counters.

## Personal archive

The Hub and global chat count exclude the same effective personal archive predicate supplied by `conversaChatArchive.service.js`. Archive is per user and applies to ordinary internal direct/group conversations. It does not delete messages, change another participant's visibility, alter support ownership, or replace secure-family restrictions.

A later incoming message beyond the actor's archived position restores that actor's conversation to their active inbox. The bounded archive/history search is authorized again when read. The archive controller, migration and UI have additional tests outside the unread aggregator suite.

## Exact notification destination

New ordinary chat notifications identify `related_entity_type: "chat_thread"`, the saved thread ID, and the exact saved message ID in `audience_json.messageId`. The action utility produces `/messages?threadId=...&messageId=...`, with a persisted agency hint when present. An arbitrary navigation URL in the notification payload cannot replace this target. A malformed chat destination does not fall back to a person's profile.

The reader obtains authorized thread metadata and locates the exact message within that thread. An older root or reply outside the first page is fetched by its exact saved ID. The reader verifies the returned thread/root/message relationship before selecting it. Opening an old destination does not acknowledge an unrelated newest page.

Every asynchronous destination step is bound to the current actor, route and open request. A late response from an earlier destination cannot overwrite the new reader. Revoked or missing access produces a generic unavailable state rather than opening a different thread. Existing notifications with a valid thread but no saved message ID can still open that exact authorized thread.

Secure-family targets retain their existing family reader and relationship checks. No notification action creates a new conversation or impersonates the original sender.

## Integration and verification boundaries

Migration `1944_conversa_personal_read_positions.sql` must be applied before code querying its new read/archive columns serves traffic. The full bounded read/explicit-unread implementation also adds its epoch/forced-unread protection in that migration; readers and writers must ship together. There is no successful-zero fallback when a required schema object is absent.

Public read mutations that include a bounded message position require an
observed epoch. An older cached frontend that supplies an ID without that epoch
must retain unread until refreshed; the server must not silently reinterpret its
request as a current manual Mark read. ID-less explicit manual commands retain
their compatibility behavior, so old cached clients that used an ID-less
automatic command cannot be made equivalent to the new reader contract. The
paired rollout must require a frontend refresh while preserving unsent drafts;
do not claim this boundary is enforced for every older browser build.

School-specific email and client-thread read endpoints use their separate
school notification/read models. They are not converted into the new generic
chat receipt API by this package's bounded-caller compatibility pass.

The initial source checkpoint was reconstructed from integrated Package 03A, including Package 02 and Package 01 cutover safeguards. During this package's integration, the verified Package 03B source exports and helpers were incorporated, and shared files were merged against that original checkpoint. The final package manifest records the exact supplied snapshots. The release coordinator must still reconcile the current upstream tips and rerun combined-source checks; a later external change is not automatically included. Preserve all transport idempotency, uncertain-delivery and attachment controls instead of replacing shared files wholesale.

Focused tests cover the aggregate contract, revoked/global deduplication edge, partial/error behavior, server-bound scope, rapid actor/folder changes, stale-response rejection, same-second email/SMS positions, canonical ticket parity, individual chat views, explicit unread, secure audit separation, omitted secure subjects, concealed mobile bodies, guardian notification reads, exact old-message destinations and delayed route changes. They also prove that pool-based disclosure authorizers finish before an epoch transaction obtains its connection. The SQL predicate suite executes disposable in-memory SQLite with only MySQL null-safe equality and scalar `GREATEST` translated. It does not substitute for migration or full-query validation on the supported MySQL version.

Production readiness still requires the final combined-source suites, native MySQL migration/epoch/concurrency checks, current-authorization signed-in journeys, and live read-count parity checks on both messaging surfaces. No live delivery, production-volume count latency or deployment is established by these focused tests.
