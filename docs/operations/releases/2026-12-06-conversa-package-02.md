# Conversa Package 02 release handoff

The feature branch is `codex/conversa-package-02-20261206`. The validated application commit is `8fa5a675267a04cf6ca0b6870827ee1868cb2420`. Its parent is the published Package 01 handoff `8242953a2ef21e35478b6eeaf107361200bca918`, which contains Package 01 application commit `076d95c3e318e3a9ab41d9d5e9b2961682999ca6`. Package 02 adds 27 application and test paths to the diff, changes no dependency manifest, and calls for no migration, rollout flag, secret, grant or historical repair.

## Release order

At 15:00 MST on December 6, Cloud Run reported 100% traffic on `onboarding-backend-codexe3f66e4c77af` and `onboarding-frontend-codexe3f66e4c77af` in `ptonboard-dev/us-west3`. The application source was `e3f66e4c77af9e5dd10b54d84220f02ca860feef`. Fetched main was `6e373f4e2b1205bfa646910b4879823fa82391e4`. Package 01 was undergoing coordinated release. This is a timed traffic observation. A final Package 01 receipt was unavailable at feature handoff.

The release checkout was based on the same Package 01 tip. Its evolving changes included an attachment-registry verification SQL correction for legacy announcement schemas and a test/config addition for that guard. Subsequently, the release checkout also gained pending maintenance checks on private attachment saves/reads and storage path validation, with a queue hold at both due-row selection and claim. A related maintenance test and release bootstrap script were also in progress. The Package 02 diff leaves those paths to the release coordinator. Its combined backend test selection imports the Package 01 attachment configuration transitively. A later guard test added there will join the combined selection. A Git branch/worktree inventory and the active release checkout were available for reconciliation. I did not locate a separate tracked active-work registry.

1. Reconcile this branch against the coordinator's **final** Package 01 receipt and exact application tree. Preserve any newer guard and test. Check differences in the resource principal, chat policy, Hub and unified inbox services, frontend Hub shell and affected test configurations. If Package 01 lands with different ancestry, replay the Package 02 application commit and the handoff on the integrated tree and rerun the affected checks there.
2. Verify the attachment list and authenticated retrieval in both maintenance and normal operation, and verify that held queued work stays held through claim. Retain Package 01's complete registry bootstrap, migration/trigger and coverage checks, protected serving route, queue/draft recovery without automatic resend, rollback conditions and coordinator verification. Carry forward the released family-reply routing and the first-confirmation provenance tests.
3. A separate Package 02 release makes authorization regressions easier to isolate. Combining with a later delivery package is possible after inspecting shared Hub/unified inbox paths and repeating the positive access, negative access, performance and signed-in checks on the combined tree. The results here cover the feature commit above.
4. For rollback, restore the previously verified paired Package 01 application revisions under the coordinator's process. Retain Package 01's schema and guarded attachment handling. Package 02 adds no database rollback step. Consider the prior release's collection exposure in the rollback decision.

## Integration and review

All 21 reviewer candidate files were reconciled. The reviewer checksum manifest passed and its checker matched 21/21 reconstructed offline preimages. Against actual Git, 15/21 matched directly. The patch applied to actual Git source without overwriting the surrounding privacy-sensitive repository lines. Six additional integration paths cover the shared provider predicate, reader, test configuration, sender-format mock and frontend status/test. The package contains the exact application diff and full reviewer-facing files. All 27 Git postimages were reproduced byte-for-byte by replaying the patch against its parent.

| Area | Integration decision |
| --- | --- |
| Chat collections | Keep the reviewer's current membership and direct/linked agency predicates in the content query before paging and counts. Limit people and group preparation to their relevant thread kinds. Preserve explicitly invited cross-agency events outside strict preview. |
| Historical clinical threads | The candidate used the individual reader per saved specialty thread. The legacy reader can also prune obsolete participant rows. For unmapped secure threads in the owning agency without a service enrollment or guardian link for the actor, use the same current-provider eligibility and assignment rules directly in SQL. Recheck original participation, expiry and assignment in the final statement. Retain the dedicated reader for mapped family/dependent threads, guardians, mobile, services and other specialties. Collection-specific checks disable the legacy detail-reader prune. |
| Mail and files | Resolve resource-organization roles for mailbox pages, notices and summaries. Scope same-address file results, preserve assigned email and private mailbox rules, and constrain file listings in a restricted preview to the preview organization. |
| Unread and UI | Propagate count failures. The Hub labels an unavailable summary, hides stale unread badges and recovers them after refresh. Existing email work remains assignable and resolvable. A scheduled synthetic reply used that record and retained manager visibility. |
| Test integration | A single static count import prevents a concurrent Vitest mock-resolution problem. Sender-format tests isolate the added access dependencies. A shared config runs the selected backend suites. The new SQLite and Vue regressions retain the existing assertions. |

## Verification

| Check | Result |
| --- | --- |
| Native Node 22.12 | 34 supplied tests and one integration regression passed with the SQLite and VM module flags. |
| Backend Vitest | 2,353 passed in the broad run and 48 gated cases were subsequently verified. The 57-case follow-up included 45 previously skipped cases. The final three ran unchanged in a separate Node 22.23.5 container against MySQL 8.0.44. All 2,401 selected cases were exercised. |
| Frontend Vitest and build | 157 Conversa cases and 661 four-handoff cases passed. The complete locked frontend production build and public-site packaging stages completed. Backend ESM services and route modules loaded in the signed-in server. |
| Disposable MySQL | Direct, linked, access-only, revoked, target-role, pagination, same-person read/unread, topic, event, historical assignment/expiry and participation checks passed. Of 1,633 recorded memberships for one test provider, 819 rows were currently authorized in the scale fixture. |
| Chrome | Three fictional nonadministrator accounts used normal login. Verified private versus shared mail, same-address file isolation, scoped counts, allowed and denied Pulse/detail, school access, cross-agency events, and two simultaneous organization folders. Separate browser drivers covered responsive inbox, unavailable-count recovery, notice review and the assign/scheduled reply/resolve workflow. All data stayed in the disposable fixture. |

The backend and frontend suite selections overlap other test campaigns. The archive records each run separately. A local test driver supplied the 503 used to exercise the unavailable badge. The app received no real message, email credential, production data or signed-in human session. An independent external reviewer acceptance receipt remains outstanding.

## Load measurements

At three concurrent reads across 128 distinct historical clients, 64 threads remained visible and 64 were denied. The reviewer candidate took 1,347 database calls per collection with p95 1,310 ms. The integrated predicate took three calls with p95 19 ms. The comparison used the same MySQL server, fixture population, individual access rules and final page size of 20. Direct membership, linked organization, access-only grant, explicit group folder, multi-organization count and target-role queries were measured separately. The archive includes plans, sample counts, wall time, pool acquisition time and client-side SQL duration estimates. Parallel calls can overlap.

In Chrome, p95 to first visible authorized conversation text was 900 ms over five warm opens and 1,040 ms over three cache-cleared opens. Composer p95 was 397 ms warm and 534 ms cache-cleared. The first Hub inbox row appeared in 794 ms with five repeat opens at p95 574 ms. These local measurements met the 1-second warm and 2-second cold/inbox goals for this workload. Cold here means a cleared browser cache against a running fixture. The measured elapsed times exclude production network, Cloud Run cold starts and real mailbox backlogs. The mail-list comparison includes existing projection and scheduling code. It does not isolate production ticket projection time.

## Outstanding scope

- **F02 and F03 remain partial.** Verify actual deployment-specific preview/demo/PIN and global/shared/delegated mailbox scopes, directory-only searches, managed group roster transitions, alternate detail readers, family/dependent persona combinations, and enrolled mobile session/push flows. A 390 px Chrome viewport was verified.
- Direct/linked revocation and the optimized clinical assignment are rechecked in the final content query. Other specialized decisions and access-only grants can change between their per-operation evaluation and the final SELECT. The request-scoped data is discarded after the operation. The time window and high-volume cost for complex guardian/service-specific histories remain release considerations.
- A revoked open tab retained text already rendered. Its next authenticated server read returned 403. Cross-tab eviction and complete client state invalidation remain open.
- **F07 remains partial.** The selected Hub now distinguishes summary failure from zero. Global unread authority, deduplication and device reconciliation remain with their later package. Delivery/idempotency, explicit ownership changes, unknown-sender review and N4 remain open.
- Preserve the prior N1/N2 family corrections and P01 N3 receipt provenance. Signed-in production delivery, historical impact, real-device push and signed-in production attachment bytes require the established release/owner workflows.
- Rollout verification should include an authorized provider retaining access, a manager retaining the handled email, denied access being excluded before pagination, the known family-reply regressions, and latency under a representative mix of special histories. Coordinate any material scope or latency divergence before promotion.

The version-controlled scenario matrix, finding register and structured validation are in [the Package 02 evidence directory](conversa-package-02/).
