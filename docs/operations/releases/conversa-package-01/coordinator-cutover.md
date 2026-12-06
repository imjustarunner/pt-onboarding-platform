# Package 01 coordinator cutover and recovery

Scope: reviewed Package 01, R01 optional-column guard correction, race-free registry bootstrap, and necessary attachment queue/rollback containment. No later Conversa package.

Owner confirmed affected staff preserved unsent browser drafts and original files. Server email drafts and message/attachment history are retained. No test message is sent in production.

## Narrow maintenance boundary

Apply pinned migration 1939 before promoting the candidate to main or allowing its startup migrator to run. Use one dedicated connection with the reviewed `bootstrapConversaRegistry` runner. It checks the actual cascade graph and pins the migration hash. Temporary BEFORE DELETE triggers cover attachment records and every observed cascade ancestor (message, thread, user, agency); a BEFORE UPDATE trigger holds attachment path changes. These guards are installed before creating the registry. The capture boundary starts only after all guards exist. Inserts continue. DDL/table locks may briefly delay ordinary chat attachment writes; requests already accepted remain in their original database records. No message-intake endpoint is disabled and no broad worker stop is used.

An explicit write lock covers the source attachment table and precreated registry through index creation, both capture triggers, backfill and zero-missing verification. Remove the temporary guards only after capture definitions, coverage and the successful hash-bearing migration ledger are verified. Never rewrite a prior ledger entry or accept a partial/old index-only migration by number. No historical attachment object is removed, moved or rewritten. Pre-boundary orphan recovery remains a separately scoped investigation.

Incoming email, SMS, STOP handling, secure-family messages and webhook receipts remain active. Their existing durable intake and retry behavior is preserved; the migration does not acknowledge requests on their behalf. Ordinary chat text remains available apart from brief normal database-lock waiting on dependent tables. Outbound canonical email, SMS and secure-family processing stay active. No queue is cleared or globally paused.

Old or invalid ordinary-chat attachment queue entries are excluded before the dispatcher limit and again at atomic claim. They remain queued with body, subject, audience and attachment metadata intact. Their owner can use normal signed-in Undo, save the restored text, reupload the original file into the selected conversation and explicitly choose Send. There is no automatic replacement send. Sending, sent, failed and uncertain deliveries retain their status and evidence; review actual delivery before any human-authorized resend. Secure encrypted payloads remain on their existing protocol.

## Recovery verified before production

Disposable MySQL 8 tests inject failure after permanent INSERT-trigger creation. Temporary guards survive; already accepted messages remain readable. Recovery validates existing definitions, resumes missing DDL and backfill, verifies coverage, appends one successful ledger entry, then removes only coordinator-owned guards. Cascade deletion after recovery leaves object classification intact. Do not restart the entire unguarded SQL file after partial DDL. On an unexpected shape, definer, grant, graph or existing ledger, retain the fence and inspect; never DROP the registry or rewrite history.

If the runner fails, retain its original execution receipt, inspect the private job execution and installed definitions, and resume only with the same pinned runner and dedicated identity. No permanent job configuration or new IAM grant is needed. A failed capture operation cannot be treated as ready. The temporary removal/path-change fence remains until verified recovery; inbound inserts continue unless a permanent capture trigger cannot write its registry, in which case that attachment write fails closed and the sender must retain its file.

## Rollback compatibility

Migration 1939 is additive and retains legacy-writer compatibility; native tests cover old-path inserts and actual FK cascades. Application rollback MUST keep the Package 01 public-route guard, authenticated reader, registry, index, permanent capture triggers and classifications. The previous unguarded E3F pair is not a safe standalone rollback after this cutover.

The verified narrow containment path is to keep/redeploy the exact tested Package 01 image pair with `CONVERSA_ATTACHMENT_ROLLOUT_HOLD=true` on the backend. This holds ordinary-chat attachment upload/read/send with a recoverable 503 and leaves legacy public objects denied. The queue filter also holds valid ordinary attachments while preserving owner Undo. Email, SMS, secure-family and text delivery remain active. Inspect and preserve in-flight/uncertain delivery states. Remove the flag only after correction and verification; queued eligible new private attachments then follow their original schedule, while legacy/invalid rows remain for owner recovery. No manual reset of uncertain deliveries is allowed.

This is attachment containment, not a claim that all application code can revert to E3F. A full code rollback needs a separately tested compatible guarded pair. If recovery requires a broader communications outage, explain the expected impact and obtain the owner's approval first.

## Release verification and receipt

Before main promotion: native recovery/rollback tests, all eight corrected read-only guards on both announcement schema variants, actual production definer/grant/schema/coverage evidence and migration hash, aggregate queue/draft preservation inventory, and explicit supported/unsupported-path accounting. Then run the established exact-main CI and paired image deployment once. Preserve every failed original run. Verify both serving build IDs, all public URL aliases/tags, anonymous access denial, authorized synthetic attachment boundaries and canonical email/family-cancellation regressions. Never authenticate as a human or Superadmin. Owner normal sign-in completes real-account acceptance.

Record actual fence/lock times, Cloud IAM/operator and automation attribution, counts, migration execution, image digests, serving revisions, monitoring, remaining normal-sign-in checks, source diff and storage cleanup in the final receipt.
