# Conversa Package 09A delivery handoff

**For the Production Delivery Owner.** The feature candidate passed local integration acceptance. The clinical release can proceed on its own branch. Durable staff drafts default to disabled. Production promotion, target-ledger verification and any later feature activation belong to the Delivery Owner.

| Identity | Value |
| --- | --- |
| Serving baseline at integration, public frontend/backend version metadata | `f5abfd368b750e81167bab38fa0e5c244032936d` |
| Published main and feature parent | `60b22f5d7868a71bfade08a8829efe444cf0966a` |
| Integrated application and executable acceptance cases | `c025fd06556c213f9d876ee1b6569ad208599cc7` |
| Feature branch | `codex/conversa-09a-native-drafts-20261208` |
| Supplied implementation ZIP SHA-256 | `03810f9eb07d7c4b7d2af64bcb6a49454c2e381232bcaf9607c17c8f0ba10835` |

## Source reconciliation

The reviewer supplied 13 paths. Seven modify existing files and six are additions. All upstream preimages matched main. Four existing paths had privacy substitutions. The semantic three-way port used the original repository files and verified reviewer preimages. The immutable path and blob mapping is in [port-manifest.json](port-manifest.json). The reviewer’s reconstructed commit exists only in the export workflow.

The export flagged three overlapping messaging files at clinical review-only tip `23782d8578927c7e929d6b4aa85aade5585941ca`. Those three blobs match the older Release C tree `32d9858f7`. Applying them over the current files would revert intervening messaging work. The separate active clinical branch inspected at `19ddd5272` introduced no changes on its own side of the merge base to the 13 package paths. Recheck the eventual integration parent before promotion. Use `git diff 60b22f5d7 c025fd065` for the complete implementation and tests.

## Implemented behavior and integration corrections

- Team Chat saves supported staff root text to a per-user, per-thread row after an authorized native message read. The explicit agency, expected actor, participation and managed posting policies guard both read and write. AES-GCM protects nonempty content with the existing chat key. The encrypted envelope binds actor, thread, agency, revision and review state. Revision conflicts preserve the competing writer’s work. Clearing leaves a revision tombstone.
- A save can wait on another transaction. The integrated writer checks access again before commit on the same connection. The native test holds the draft row, removes the participant while the save waits, and verifies a denial with the prior revision intact. The reader rechecks before revealing stored content. No draft text is included in operational errors.
- Team Chat discovers the capability even when a direct link opens before the sidebar loads. Its CORS contract exposes the two required headers on allowed origins. A missing key on an enabled backend advertises unavailability and keeps the paired composer from bypassing the review check. The default-off backend continues serving native message reads.
- Returning to a thread requires a fresh draft read. Late A/B/A results and prior-session or prior-company drafts cannot restore into the current composer. Conflicting typing during a delayed first read is retained for explicit resolution. A server-confirmed fence can be released if the client knows it never dispatched the POST. Once a POST may have committed, review survives reload. A valid positive message ID is required for confirmed clearing.
- Staff Hub secure topics reopen only when present in the current authorized timeline. Guardian drafts stay in session memory and bind to the verified recipient set and thread. Current subject or audience access precedes restoration. Both composers keep send feedback separate from reader errors.

## Verification

Node 22.16.0, MySQL 8.0.44, full production frontend build, and Chrome with normal synthetic staff and guardian sign-ins were used. The tests ran on a loopback-only application and disposable database. [Validation evidence](validation.json) lists individual outcomes, inherited skips, timings and first-run failures. Suite counts overlap.

| Check | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Reviewer’s focused suite | 20 | 0 | 0 |
| Native MySQL migration, authorization, concurrency and recovery | 7 | 0 | 0 |
| Combined frontend | 433 | 0 | 0 |
| Mounted Guardian Portal | 30 | 0 | 0 |
| Combined backend Packages 04–05 | 571 | 0 | 33 |
| Backend Package 07 preservation | 593 | 0 | 51 |
| Backend attachment suites | 49 | 0 | 10 |
| Backend resource access | 161 | 0 | 0 |

The preimage failed both selected mounted regressions for authorized secure-topic return and deep-link draft restoration. The integrated components pass both. Chrome exercised two real tabs, independent logins, scoped drafts, fresh sign-in, offline and reconnect, successful native sends and an attachment-only PNG. The lost-response test let the local server accept the real POST, dropped the response, reloaded and verified the blocked review and a single POST. The guardian journey exercised an actual subject, offline retry, restored reply and revocation of the original access. The compatibility browser run exercised default-off, missing-key, fresh-process reads and exact-origin preflight.

The existing Team Chat route rejects a synthetic `.txt` upload with HTTP 500 even though the picker offers it. The rejection happens in the pre-existing media filter in `backend/src/routes/chat.routes.js`. PNG upload and attachment-only submission passed. Leave the attachment finding open with its existing owner. The initial Vite build exhausted the default Node heap. The full build passed with an 8 GiB heap limit.

Thirty local indexed reads measured 12.7 ms median and 21.1 ms p95. Thirty writes measured 13.9 ms median and 23.0 ms p95. This sample measures the actual controller plus native authorization and database work on the development host. Production capacity and retention behavior require coordinator evaluation.

## Rollout and recovery

1. Keep `CONVERSA_NATIVE_DRAFTS_ENABLED` absent or false during ordinary release coordination. Confirm the paired candidate and required CI, then check the target migration ledger, physical schema and any intervening reservations. Repository main ends at 1948. The 12 local worktree registers and available history showed a single proposed 1949 from this feature. Migration 1941 and the projection worker retain their separate gates.
2. Use only `database/migrations/1949_conversa_native_thread_drafts.sql`, SHA-256 `715e12c40bd6efc1686a77ccc39f9f651053dd4d49012a8fe5f60cccd235b2d6`, subject to the target verification. It creates an additive InnoDB table. Inspect columns, unsigned revision, actor/thread primary key, agency index, FK types and cascades. If a table already exists, verify its physical definition before accepting the ledger. Preserve existing rows and historical migrations.
3. Verify the backend’s primary 32-byte chat encryption key and expected key ID via the existing secret references. Retain access to older decryption keys across rotations. Exercise a synthetic encrypt/read/CAS/discard round trip in the intended paired staging revision. Confirm no-store and capability headers through the deployment proxy. Confirm retention duration, deletion authority and audit procedure for private staff drafts before enablement.
4. With all backend and frontend revisions compatible, use the coordinator’s existing feature rollout and health process. Verify cross-origin behavior, per-user draft isolation, CAS conflicts, review restoration, availability errors and p95 write/read latency. Local evidence covers the paired implementation and default-off HTTP contract. Hosted revision pairing and production monitoring remain release checks.
5. For an enabled fleet, count unresolved review rows using aggregate metadata before downgrade. Retain ciphertext, tombstones, audit history and required key versions. Communicate the older client’s recovery limitations. Reconcile affected ambiguous sends with authorized evidence before unlocking, clearing or enabling a retry. Disabling the feature removes client enforcement on legacy surfaces. Preserve the table during rollback. No replay, retrospective release or automatic resend accompanies 09A.

## Reproducing the checks

Use a disposable loopback MySQL 8 instance with separate `perf_09a_main` and `perf_09a_clinical` databases, isolated test credentials, an ephemeral chat key and normal application login configuration. Set `PERF_ISOLATION_MODE=1`, `NODE_ENV=test` and `SKIP_DB_CONNECT=1`. Supply only synthetic secrets in the process environment. The checkout requires its existing checksum-verified private catalog for full API startup. Run the repository schema bootstrap, verify 1949 independently and leave 1941 deferred. The historical fixture bootstrap emits warnings recorded in validation.json.

From the repository root, set `PACKAGE09A_FIXTURES` to a private local filename and run `node docs/operations/releases/2026-12-08-conversa-09a/seed-local.cjs`. It creates synthetic provider, staff, guardian, family and company fixtures. Its protected local output contains the synthetic login password and must be retired with the test instance. Set `CONVERSA_NATIVE_DRAFTS_ENABLED=true` only on this disposable server for enabled cases. Under Node 22 run the following from this directory’s repository root, replacing `$QA` with `docs/operations/releases/2026-12-08-conversa-09a`.

```sh
node --test "$QA/native-drafts.test.mjs"
node --test --test-force-exit "$QA/native-mysql.mjs"
(cd frontend && NODE_OPTIONS=--max-old-space-size=8192 npm run build)
node "$QA/bootstrap-local.mjs"
# In a second terminal
PERF_FRONTEND_PORT=41097 PERF_BACKEND_URL=http://127.0.0.1:41098 node performance/scripts/local-frontend-proxy.mjs
# In a third terminal with the same isolated environment
node "$QA/browser.mjs"
node "$QA/guardian-browser.mjs"
CORS_ORIGIN=http://127.0.0.1:41098 node "$QA/bootstrap-compat.mjs"
```

## Package 09B and finding ownership

- **D-01** has a validated 09A implementation for native internal staff root text. Hard refresh can still lose an unacknowledged edit. Durable Hub/My Messages, secure staff and guardian composers, replies, email/SMS, attachment persistence and broader save-state UX remain open.
- **D-02** has mounted staff Hub and signed-in Guardian Portal coverage for the corrected in-session paths. Secure drafts intentionally remain memory-only. Preserve recipient validation when broadening persistence.
- **D-03** has validated pre-dispatch recovery and uncertain-send review for the covered teams and families. The durable fence applies only on supported native staff roots. Server-enforced idempotency and reconciliation across other clients, tabs, composers and transports belong to 09B. A missing response or absence from an inbox is insufficient evidence for a retry.
- D-04/D-05, inbound RC-D12/CR-29, shared inbox ownership, controlled SMS, historical queues, unread badges, the attachment 500 and platform performance remain with their existing owners. This candidate changes no external transport. No historical communication was submitted or reconciled.
