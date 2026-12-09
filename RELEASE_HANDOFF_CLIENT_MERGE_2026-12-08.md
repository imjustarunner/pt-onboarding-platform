# Same-agency client merging — release handoff

- Feature branch: `codex/same-agency-client-merge-20261208`.
- Base: current remote main `2e0db5d6b6c4dea51a33a7763d6084311f6ae588`.
- The completion message supplies the full pushed feature commit. Verify that exact remote tip before integration.
- Implementation only. No main promotion, deployment, production migration/configuration change, live client merge, outgoing message, or application sign-in was performed.
- **Awaiting the separate release chat. Not deployed.**

## Problem and resulting behavior

Client Management's merge review previously sent same-agency charts with signed notes or claims into the chart-link workflow. That retained the duplicate charts. Inactive office charts were also blocked from comparison, the directory required exactly two selected records, and a full middle name versus its initial could leave a third chart out of the candidate group.

Same-agency office/clinical duplicates now use the actual merge, including inactive charts and charts previously linked by mistake. Select 2–20 records, compare their fields and retained records, choose the surviving chart, and confirm the identity. Source charts are archived with `merged_into_client` history. The keeper's active/inactive status is retained by default rather than inherited from a newer archived source; an explicit field selection can override it. A completed merge cannot be repeated using an archived source.

The duplicate scan includes inactive office records by default. Matching middle-initial/full-middle-name variants with the same verified birth date are candidates for review; distinct complete middle names, suffixes, first/last names, or birth dates do not authorize a merge. Every selected pair must pass identity verification, so an initial cannot bridge two conflicting complete names. Manual directory selection remains available when a candidate is not automatically detected.

Previously linked duplicates within one agency remain visible until consolidated. Same-agency consolidation retains any existing cross-agency identity on the keeper and retires only selected source memberships. Other agencies' chart records and memberships remain intact. Existing agency authorization and existing-link scope checks still apply.

Cross-agency charts retain the separate chart-link workflow. The existing two-chart school reconciliation, protected-school-history fallback, guardian access review, and stale-comparison guards remain. School charts must be reviewed two at a time; this change does not bypass the school evidence reconciliation through a multi-chart office merge.

Client Management and the client duplicate drawers in the AuricWell Clients/Records views now use the same reviewed merge component. Three selected records, including an inactive office chart, can be compared without restoring the inactive chart. A server response reporting a link cannot be presented as a successful merge.

## Signed and financial evidence

The normal merge uses the existing two-plane XA transaction and durable `client_merge_operations` journal. For signed source notes it retains the immutable original revision before reassociation; legacy signatures are observed without creating a new human signature or review attestation. Operational note/encounter/addendum/claim associations move to the keeper. Original revision snapshots, including original encounter client IDs, content hashes, signatures, approvals, audit records, signed note/addendum content, and claim financial fields/submitted payloads are retained.

New clinical audit rows identify the merge operation, record, agency, original source chart, keeper, original revision/hash, and actual requesting application's audit actor. No production application identity was assumed for this implementation. Only synthetic test identities were used in the isolated local database.

The new database guard allows only an exactly audited signed-record client reassociation with the preserved original revision/hash. Unreviewed reassociation, signed content/signature changes, signed-addendum no-op updates, and reassociation-audit edits/deletes remain rejected. Before XA commit, content and history hashes are checked again. An unexpected signed or financial change fails the merge and rolls back both data planes. Missing signature-history or reassociation storage fails closed.

## Required migration and release order

1. Verify existing main migration `1910_client_merge_operations.sql` and actual two-plane XA support using the established release checks. The implementation tested XA locally; production grants/readiness were not probed here.
2. Verify clinical immutable-revision migration `027_immutable_note_revisions.sql` and covering-attribution migration `052_covering_note_signature.sql`.
3. Apply new clinical migration **`database/clinical_migrations/055_reviewed_client_merge_reassociations.sql`** using the supported clinical migration runner before promoting the new backend.
   - SHA-256: `167dc42f7266407dc5b0e27f85fcbeaa819d0dcf2abcbfd3c41dfe37a12a4a92`.
   - Creates append-only `clinical_client_merge_reassociations` and replaces the signed-note and signed-addendum update guards with the reviewed-reassociation exception. No existing chart data is merged or backfilled.
   - Verify the physical audit table and all four trigger definitions, as well as the migration ledger/hash. Do not blindly replay a partially applied migration.
4. Integrate and release paired backend/frontend through the separate release coordinator. No new environment variable, external service, package installation, or worker activation is required.
5. Verify the normal signed-in merge workflow with an authorized test account. The owner can then review/merge the affected same-agency duplicates through the UI. Existing production duplicates have not been repaired by this branch.

Keep the append-only reassociation table and immutable original versions when rolling back a binary; do not reverse a completed merge, rewrite signatures, delete audit rows, or replay transfers. An interrupted durable XA decision uses the existing operation reconciliation path rather than a new merge attempt.

## Validation

- Backend Vitest: **98 passed**, 7 files, **0 failed / 0 skipped**. Includes actual local MySQL SQL tests, not mocked transaction results.
- Frontend Vitest: **48 passed**, 5 files, **0 failed / 0 skipped**, including the wider Client Management setup/directory suite.
- Node name/identity utilities: **27 passed**, **0 failed / 0 skipped**.
- Backend syntax: all 10 changed/new backend JavaScript files passed `node --check`; `git diff --check` passed.
- Full application Vite build: passed, including the final inactive-chart label adjustment (7,871 modules; final build 2m 4s). Existing mixed static/dynamic import and large-chunk warnings remain. The initial build also warned about its task-owned output directory being outside the project; the final build explicitly emptied only that task-owned directory.
- Actual SQL coverage includes three same-agency office charts, an inactive source, an existing same-person link plus another agency's chart, source archival, enrollment-file retention, signed and legacy-observed notes, signed addenda, immutable snapshots/hashes/signatures, and paid claim payloads/amounts across separate databases. A deliberately injected claim-amount change is rejected and both database branches roll back; retrying the unmodified merge then succeeds. Unreviewed signed reassociation and post-merge tampering remain rejected. Existing interrupted-XA recovery tests also pass.

Reproduction failures retained in this account: the former implementation's same-agency link expectation and archived restrictions were reproduced. The first signed-record merge attempt hit the existing immutable client-ID trigger, which is why migration 055 is required. Intermediate new UI tests failed due to fixture expectations for optional merge fields, exact error text, and a missing stub name; those fixtures were corrected without weakening existing integrity assertions. The wider directory test was updated to require the newly supported inactive-chart comparison checkbox.

Not run: authenticated browser/live readiness checks, production database inspection/migrations, production record repairs, MySQL 8 CI, and email/text delivery tests. Local SQL validation used MySQL 9.5. No CI or deployment workflow was dispatched. Public-site post-build generators were not run; the changed app was validated with the full Vite application build. The release chat retains combined-source CI, target database/version checks, paired deployment, and live readiness verification.

## Storage and work preservation

The branch was developed in an isolated temporary sparse checkout, using existing dependencies through symlinks. The original dirty checkout and unrelated worktrees were preserved. Task-owned MySQL data, build output, logs, symlinks, and temporary checkout are removed after tests and remote commit verification when no process is using them. The branch and committed handoff remain available remotely.
