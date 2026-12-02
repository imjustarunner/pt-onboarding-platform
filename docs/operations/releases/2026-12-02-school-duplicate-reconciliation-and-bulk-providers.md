# School duplicate reconciliation and bulk provider changes

Implementation handoff dated December 2, 2026. **Awaiting the separate release chat. Not deployed.**

Branch: `codex/client-duplicate-reconciliation-20261202`

Base: `origin/main` at `121008db006502de13be242ee1420839e6c1a54a`. The implementation receipt supplies the full pushed tip SHA. The existing main checkout and unrelated work were preserved.

## Resulting behavior

- Possible duplicates includes initials/DOB matches after punctuation, spacing, case and accent normalization. Full legal names can supply the standard first-three/last-three initials when imported initials are absent. Legacy school charts with initials but no stored name or DOB are included in the scan. Missing-DOB candidates require the same agency and school, have an explicit review label, and remain separate pairs rather than connecting several children who share initials.
- Same-agency school pairs have a reviewed reconciliation path in both Possible duplicates and the selected-client **Merge accounts** dialog. It requires two charts, identity confirmation against the original school/enrollment records, and a valid DOB on at least one chart. Conflicting DOBs and different complete legal names block the initials shortcut. Ordinary and cross-agency identity rules remain strict; cross-agency records are linked through the existing workflow.
- The older school chart supplies care status, including **Being Seen**, provider, service days, primary school, school year and existing care/ROI metadata. All school affiliations and school-year memberships are retained. This policy applies whichever chart ID is kept, and original school chronology is retained for a later third-duplicate reconciliation.
- The fuller/completed update chart supplies legal identity, demographics and completed Bring up to date import state. Staff can review the donor for overlapping update sections. Distinct imported sections, intake/enrollment documents, private attachments, guardian ownership, service enrollments and provider assignments are retained. Import contexts and insurance encryption are rebound to the surviving chart; encrypted private attachments retain their original encryption identity without rewriting ciphertext or signatures. Source charts and original audit events remain available, with appended reconciliation history.
- Review tokens cover the chart, assignment, service, guardian and import state. The server rechecks under scheduling and database locks. Conflicting access, overlapping unique records, source signed clinical notes, finalized intakes and immutable school appointment evidence fail without a partial merge. For immutable source records, retain the chart containing those records when possible; if both charts contain such evidence, use clinical reconciliation rather than a destructive merge. This tool does not approve uncertain identities or run unattended merges.
- Client Management's selection toolbar now has **Change provider…**. Staff choose an agency, service, provider and optional school day, review each client, then confirm eligible changes. The existing day(s) can be kept. Batches support up to 200 clients per agency, with other agencies kept selected for separate batches.
- Bulk changes enforce care access, agency scope, provider eligibility, service offerings, insurance admission, active client status and school schedule/capacity. Multiple ambiguous services, ended services requiring explicit reactivation and upcoming appointments with the previous provider block the affected client. Existing appointment providers and signed records are not changed. Previous service episodes/history are retained, school slot capacity moves atomically, and normal assignment synchronization runs. Results identify updated, unchanged and failed clients; blocked/failed selections remain available for follow-up.

No production records were read or repaired by this implementation. Users perform reviewed merges and provider changes after release through normal sign-in.

## Validation

Node 22.12.0; installed dependencies reused without an install. All database fixtures were synthetic in an isolated local MySQL 9.5 instance with networking disabled.

- Backend: **69 passed, 7 files, zero failures or skips**. Includes real SQL reconciliation in both keeper directions, missing client type, encrypted import/insurance preservation, migration repeatability, school-year union, stale review rejection, signed-note guard, late-failure rollback, atomic commit/rollback across two schemas on one server, bulk service history/status/day retention, slot accounting, partial capacity failures and future-appointment blocking. Unit coverage includes conflicting identity, repeated reconciliation chronology, two-server refusal, source selection and access restrictions.
- Frontend: **39 passed, 4 files, zero failures or skips**. Covers legacy school review, older-status selection, missing-DOB handling, confirmation and stale-response behavior, bulk preview/apply/blocked receipts, day-change invalidation, selection retention, and existing duplicate panel/workspace behavior.
- Node duplicate/merge utilities: **23 passed, zero failures or skips**. Covers initials variants, missing-name/DOB inclusion, derived-initial labels, ambiguous pairs, exact identity rules and existing field-choice behavior.
- Application production build: **passed** in 1m 22s with a 12 GiB Node heap, including all five configured Vite entries. Public assets were read from an existing clean checkout with the same public-tree revision. The temporary config changed only `publicDir` and `build.copyPublicDir:false`, avoiding a second 673 MiB asset copy. Vite reported its existing large-chunk warning. Generated application output was 61 MiB and is reproducible.
- `git diff --check`: passed.

Commands from the repository root:

```sh
EVIDENCE_MYSQL8=1 EVIDENCE_TEST_SOCKET=<isolated-local-test-socket> node frontend/node_modules/vitest/vitest.mjs run --config backend/vitest.school-reconciliation.config.js
node frontend/node_modules/vitest/vitest.mjs run --config frontend/vitest.school-reconciliation.config.js
node --test backend/src/utils/__tests__/clientNameDuplicate.test.js backend/src/utils/__tests__/identityHygiene.test.js
```

Earlier development runs exposed a school-year SQL ambiguity and incomplete synthetic assignment fixtures; both were corrected and the affected suites passed afterward. Final validation has no unresolved failures.

Not run: full `npm run build` static-site packaging, repository-wide suites, authenticated browser tests, production data checks, live performance measurements, real email/intro/assignment delivery or deployments. Assignment side-effect dependencies were mocked in tests. The release coordinator must validate the integrated branch and complete established packaging and paired release checks.

## Migration, configuration and release requirements

1. Apply main-database migration `1910_school_client_reconciliation_document_context.sql` before school reconciliation is used. It idempotently adds nullable `client_phi_documents.encryption_source_client_id`. It does not backfill or rewrite files. Coordinate migration numbering with other handoffs if necessary. No new clinical migration is required.
2. Main and clinical chart stores must be schemas on the **same MySQL server**, and the main connection must have the existing clinical-table permissions in that schema. School merges deliberately refuse a two-server setup so one chart cannot commit while the other rolls back. Verify that requirement in release readiness; do not remove the atomicity guard. Existing encryption/KMS configuration is reused; no new secret or environment variable is introduced.
3. Release backend/frontend together through the separate release chat's established process. No new worker, automatic backfill, mass merge or production-data operation is part of this branch. Review the per-client confirmations and blocked receipts through normal signed-in use after release.
4. The earlier handoff is separate: `codex/school-portal-documents-assignments-20261202` at `b9470b376f8ef22e0b840c890b8a6ec6b203d097`, documented in `docs/operations/releases/2026-12-02-school-portal-documents-assignments.md`. That commit is **not** included in this branch's base. The release chat must integrate both handoffs to release the earlier branding, supporting-document, assignment-removal and appointment-loading fixes alongside these changes.

No application identity or superadmin session was used for agent work. No main merge/push, deployment, deployment dispatch, deployment cancellation or production-data change was performed. Temporary synthetic databases, application build output and the clean pushed checkout are removed after verification when no process needs them.
