# Conversa implementation package 01

**Coordinator handoff for feature branch `codex/conversa-package-01-20261206`.** Integrated application, migration and tests are at `076d95c3e318e3a9ab41d9d5e9b2961682999ca6`. The handoff commit on the same branch adds verification, the release guard and this report. Use the branch tip for review. Production execution belongs to the designated coordinator.

The normal email workflow assigns, answers and resolves the existing email record. A synthetic support account claimed an existing canonical ticket and opened its normal reader. On an email with a historical app-ticket link, a signed-in support account assigned the original email, staged a native reply and resolved the same record. Its historical ticket ID and explicit ownership survived. No extra Create Ticket or Create Follow-up step is required. The scoped support account could open its authorized work in A and could not open a different person's private mailbox in B.

## Source and ownership

| Input | Reconciliation |
| --- | --- |
| Original architectural review | `27f06c83a3d62237a0bdf9cb5b642c284029271a` |
| Supplied and observed serving application | `e3f66e4c77af9e5dd10b54d84220f02ca860feef`. Two read-only Cloud Run traffic observations found 100% on both matching revisions in `ptonboard-dev/us-west3`. |
| Fetched main and feature parent | `6e373f4e2b1205bfa646910b4879823fa82391e4`. Its only tree difference from serving was `.github/workflows/provider-referrals-release.yml`. Main still matched at the final fetch. |
| Primary checkout | Local `main` pointed at `acada9f7b`. An isolated worktree based on fetched `origin/main` kept all primary-checkout changes intact. Eleven dirty/untracked paths intersected the package manifest. The exact list is in the validation file. Neither other extant release checkout had an uncommitted overlap. The separate message-count ref was still at the older evaluation baseline. |
| Reviewer ZIP | SHA-256 `782e58949713e2152e198309230f61bd4530417da289b386687ab22d2f6d62d7`. Internal checksums and patch SHA matched. The repository-mode preimage checker matched all 41 originals and found all 42 new paths available. |
| Application diff | Run `git diff --find-renames 6e373f4e2b1205bfa646910b4879823fa82391e4..076d95c3e318e3a9ab41d9d5e9b2961682999ca6`. Use the feature tip in the second position to include release evidence. |

All 83 reviewer paths were integrated. Fifteen originated in privacy-transformed files. The port checked every original hunk against the unredacted file at the equivalent line, retained actual unchanged bytes and verified the reviewed result hash for every non-transformed file before adaptations. Four tests had changed privacy context: `familyNotificationReplyRouting.test.js`, mobile `agencyScope.test.js`, mobile `conversa.routes.test.js`, and `MessagesHubShell.threading.test.js`. Existing routing domains, QA identity restrictions and unrelated fixtures were retained. Changed synthetic fixture lines use the reviewer’s consistent inputs and assertions. No reviewer hunk was dropped. The four earlier implementation branches and migrations were already represented in the base.

## Integration changes beyond the supplied patch

- **Ordinary attachments in delayed sends.** The Hub could accept a legacy upload into its queue and discover the invalid reference at dispatch. `enqueueHubMessage` now invokes the same thread/uploader validation before inserting an internal queue row. A new disposable SQL case checks refusal, owner recovery of a legacy item, retention after cancellation, inability to claim it again and explicit enqueue with a newly uploaded file. Existing secure payload encryption and dispatch protocols are preserved.
- **Attachment reads with the optional announcement column absent.** The broader secure-subject suite initially failed because the attachment metadata query always requested `m.announcement_id`. The desktop and Hub readers now use the repository’s schema check, selecting a null announcement identity when unavailable. The public announcement exception requires an actual identity. The secure-subject suite passes against its original schema.
- **Mobile preview fixture.** Updated its membership query fixture for the fresh active-agency join. Its strict direct-thread check asserts tenant, null-safe organization binding and exactly two participants. This preserves the original QA-scope contract with the new SQL.
- **Recipient confirmation form.** Chrome submitted the normal HTTPS form with an opaque Origin under the inherited no-referrer policy. The endpoint returned 403. The form now sends an origin-only referrer using `strict-origin`. The token path stays out of the referrer. The unchanged same-origin check accepted the normal POST with a 303, and a repeat visit showed the recorded confirmation. Regressions cover the headers, deliberate click, expired link, replay and cross-origin denial.

## Verification

| Check | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Candidate backend, including 27 guarded MySQL cases | 333 | 0 | 0 |
| Candidate frontend | 156 | 0 | 0 |
| Four-handoff backend, final source | 2,015 | 0 | 0 |
| Four-handoff frontend | 661 | 0 | 0 |
| Secure subjects, attachments and queue recovery | 127 | 0 | 0 |
| Cancellation notice clarity, including native bcrypt import | 176 | 0 | 0 |
| Canonical ticket email services, Node test runner | 56 | 0 | 0 |
| Ticket desk frontend | 46 | 0 | 0 |
| Scoped Chrome journeys | 13 | 0 outstanding | — |

Counts overlap. Node 22.12.0 passed syntax checks on 80 JavaScript files and compiled six changed Vue components. The full frontend production build completed with actual SSTC and branded site assets, including post-Vite site build steps. The first npm postinstall Vite invocation exhausted the default 4 GiB heap; its script masks build failures. The explicit build with a 12 GiB heap exited successfully. Output included bundle size, dynamic import and font resolution warnings. Existing backend dependencies matched nonoptional lockfile package versions and loaded native bcrypt; the frontend used its actual lockfile.

The 27 native candidate cases cover the attachment registry, durable classification, existing email associations, N1/N2/N3, SQL locking and rollback. An additional disposable bootstrap rehearsal matched both complete trigger bodies with the migration, verified a known legacy reference and a pending old upload, and retained the sole classified key after a real thread cascade removed its attachment. The read-only verification SQL and coordinator rollout procedure are linked below.

Chrome ran the built application with real local auth, route modules, database and scoped provider, support and guardian automation accounts. Verified journeys include both ordinary Team chat and the Communications management Support Hub, the provider inbox with no worker tick, out-of-order opens, passive refresh with zero extra receipts, correct tenant and revoked membership behavior, the secure family audience, protected upload/download, original email assignment/reply/resolve, canonical claim and read, and owner-only recovery without automatic resend. Synthetic exact-parent ingestion preserved an unrelated cancellation and recorded the first method. The email body rendered in **131 ms** locally; request `p01-1174` reported 26 ms to first response and 25.8 ms upstream at the fixture proxy. It made zero sender-setup requests before rendering. Browser data represents local fixtures and this observation window; production acceptance and transport delivery require separate evidence.

The first secure-subject run had 20 failed cases before the optional-column and mobile fixture corrections. The first preservation run left 46 optional cases gated; the final one enabled all of them. Running four Node test files through Vitest initially collected no Vitest suites; their native runner passed all 56. Browser fixture setup initially lacked schema fields and a sender identity. Other preliminary browser runs selected the wrong same-named tenant row, counted an explicit open receipt still in flight or waited for body text from a collapsed previous message. Each was retested using a specific row, a settled explicit receipt or a freshly seeded email. A normal authentication cooldown was honored. The HTTPS form 403 required an application change. Test setup, intermediate failures and final evidence are distinct.

## Commands and evidence

From the repository root, use Node 22 and the locked dependency setup. The Node test and Vitest configurations have different entry points. The backend candidate requires `CONVERSA_TEST_MYSQL_SOCKET=/tmp/conversa-candidate-mysql-<run>/mysql.sock`, `CONVERSA_ATTACHMENT_MYSQL_TEST=1`, `CONVERSA_ATTACHMENT_MYSQL_DISPOSABLE=isolated_synthetic_only`, and `CONVERSA_ATTACHMENT_MYSQL_SOCKET` pointing to the same owner-only socket. The socket must terminate at a dedicated disposable MySQL 8 instance. The four-handoff configs use their separate guarded fixture settings in the existing four-handoff CI workflow.

```sh
frontend/node_modules/.bin/vitest run --config backend/vitest.conversa-candidate.config.js
frontend/node_modules/.bin/vitest run --config frontend/vitest.conversa-candidate.config.mjs
frontend/node_modules/.bin/vitest run --config backend/vitest.four-handoff-release.config.js
frontend/node_modules/.bin/vitest run --config frontend/vitest.four-handoff-release.config.mjs
frontend/node_modules/.bin/vitest run --config backend/vitest.secure-subjects.config.js
frontend/node_modules/.bin/vitest run --config backend/vitest.cancellation-notice-clarity.config.js
SKIP_DB_CONNECT=1 node --test --test-force-exit backend/src/services/__tests__/supportTicketEmail*.test.js
(cd frontend && node_modules/.bin/vitest run --config vitest.support-email-rollout.config.js)
NODE_OPTIONS=--max-old-space-size=12288 npm run build --prefix frontend
```

The source of the original independent bot report is `Conversa-Independent-Test-Report-AuricWell-QA-Coordinator.zip`, SHA-256 `6c50b180d0adc45b057297a2c2e14b2955f846b08d8f0e3937cfc5dee358127d`. Its earlier 65 journeys had 22 passes, 30 failures, 3 partial and 10 untested, with no identified application revision. That report predates this branch. A new independent post-candidate bot result and live signed-in delivery evidence remain outstanding. The reviewer’s next packages retain ownership of the remaining architecture work.

- [Per-suite results, browser evidence, overlap paths and registry rehearsal](conversa-package-01/validation.json)
- [Disposition of F01–F19 and N1–N4, including scope and follow-on work](conversa-package-01/finding-status.csv)
- [Migration, quiescence, recovery, cutover and rollback procedure](conversa-package-01/attachment-rollout.md)
- [Read-only registry and queued-upload verification SQL](../../../database/release-guards/1939_conversa_registry_verify.sql)

## Coordinator decision

Hold migration and cutover until the live ledger, capture privileges and definer, queued and open draft inventory, rollback fencing, and guarded public-route traffic are verified. Keep original audit events, historical chart records, first receipt provenance and explicit support assignments. Validate signed-in behavior on the promoted pair through authorized accounts. No production migration, data repair, outbound test email/text, merge to main or deployment was performed by this integration.

F03/F08 remain partial. Global counts and read authority, notification destinations, transport/outbox recovery, ticket projection cost, management review, retained notice classification, restricted tenant-specific unknown-sender handling, personal DM archive/search, N4 reassignment provenance and historical impact remain open. The approved product decisions continue to apply.
