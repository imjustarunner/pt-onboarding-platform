# Conversa02/03A/03B and actionable note signing coordinated release

Owner-supplied release handoffs and AGENTS.md standing release authorization apply to ptonboard-dev/us-west3, onboarding-backend and onboarding-frontend. Cloud IAM and CI attribution stay explicit; no human application identity, messages or clinical record corrections are authorized by this deployment.

## Integrated sources

- Package02 application8fa5a675267a04cf6ca0b6870827ee1868cb2420, publishedb6800701becd100c6e6e725467b1c4cbf37a242a.
- Package03A application918c162a6085d6a6f883fdf6126c7b79d5e1a544, publishedb2c394038f82ca6ab4bf9c1a8448aa37ac2c129b.
- Package03B application388a4222c4cdd3bc3e352179cfaa940ab6420216, published7e2d7e0e5e02134c1b6bf7301570aa670e1e4423.
- Actionable notesd3ef5b7c43279f60b1941ba98a87fa12972a4458, branchcodex/actionable-note-signing-20261206.
- Release branchcodex/conversa-packages-02-03-release-20261206. Package03B already contains02,03A, Package01 and main e7472bc075838eb8c99da3f7e438ff9874622031. No constituent commits are replayed. Packages04/05 are excluded. Clinical integration merged without conflicts; its error-handler addition preserves projection-worker gating.

## Schema and gates

Apply only1940_conversa_send_intents and clinical049_diagnosis_recorded_at, after exact source, prerequisites, same-server identity, prefix collision, ledger and schema checks. The pinned native manifest covers binary send-key collation and unique indexes.049 backfills only the explicit diagnosis-clear chronology specified in its source; no claims or other clinical documents are rewritten. Verify existing migrations without replay. Clinical040 remains intentionally skipped.

1941_conversa_ticket_projection_work remains separately gated and unapplied. Bootstrap and the ordinary migration CLI exclude it without creating a fake ledger record. Backend deployment explicitly keeps CONVERSA_EMAIL_PROJECTION_WORKER=false. Read-time synchronization remains. No global binary-log policy or privileges are changed.

## Cutover, recovery and rollback

No broad communications outage or queue suspension is planned for these additive changes. Existing incoming email/SMS/chat ingestion continues. Accepted message bodies and existing queues remain in place; no queues are deleted, uncertain deliveries resent, or historical attachments removed. The pre-existing Notifyre delivery-callback race below limits status confirmation.

Paired deployment stages the frontend and validates the backend before promotion; retire former backend workers through the established process. Private attachment upload/read, permanent registry/index/triggers, legacy-reference queue holds, owner Undo/reupload and recovery checks from Package01 remain. Do not bootstrap1939 again. Retain the previous verified immutable images and keep1939,1940 and049 schema additions on rollback. Previous Package01 recognizes existing queued/queued_secure rows and marks stale sending rows for review, without requeuing failed deliveries; it does not provide the new direct-send reservation protection. A rollback is therefore an emergency guarded recovery, not a claim that the new duplicate-send protections remain enabled. Preserve all send intents and receipts and require delivery-history review rather than resend. Never roll back to an attachment-unguarded image. Any broader communications interruption requires the owner's approval.

## Independent verification and limitations

Published native suites passed109 checks. Integrated Conversa backend passed2422 with one unchanged browser-gated check left for CI Chrome. Clinical targeted suites passed219 backend (including16 isolated MySQL persistence and16 SQLite task checks),195 frontend and2 native Node checks. Required schema/startup rehearsals passed with exact manifest, no-replay and1941 exclusion checks. Original failed runtime, clock and runner setup evidence remains in the coordinator artifacts. CI performs the complete existing release validation and immutable paired image builds; no duplicate local full build is required.

The early Notifyre callback race is independently reproducible in actual handler SQL and MessageLog outcome binding: an authenticated callback before canonical SID binding is acknowledged, its exact replay is deduplicated, and the native log remains accepted/sent; the control callback first arriving after binding records delivered. The handler is unchanged from Package01. Invalid signatures are rejected. This is an existing limitation, not a newly introduced regression or a verified fix. Do not infer delivery from acceptance, automatically resend, or repair historical receipts. Future correction requires retained provider/account-scoped evidence and exact after-bind reconciliation; it is outside this bounded release and may overlap later packages.

Aneta's H0002 workflow reviewer and eligible licensed billing-supervisor configuration require a scoped production readiness read. Pauline's restriction remains unchanged. Historical imported records and claims still require authorized application review. Normal signed-in clinical and Conversa acceptance remains with authorized staff; no human or Superadmin application session is used by the coordinator.

Final live commits, execution identities, migration counts, cloud revisions, worker image, health observations and limitations are recorded in artifacts/conversa-packages-02-03-release-20261206/RELEASE-RECEIPT.txt after deployment.
