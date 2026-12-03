# School merge protected histories and overlaps

Branch: `codex/school-merge-overlap-reconciliation-20261202`.
Base: `4ea47b742bd3d68446e00bf575e81d3dfa204775` (`origin/main`).
The implementation chat's final handoff supplies the exact pushed commit SHA.

Awaiting the separate release chat. Not deployed.

## Reported failures and resulting behavior

The owner supplied ten failed-request references in four categories:

| Category | Request references |
| --- | --- |
| School appointment keeper | `fe682025-96c3-4204-b33e-260d0dcb9788`, `db249567-1fad-4d58-9209-d692d8281092`, `6ad1085f-7f15-477e-a4b4-b940e4e59502`, `bc2212d3-7958-427c-b062-9452dbfb8931` |
| Legal name / birth date | `43933575-c513-42cb-962a-08a9801ccb15`, `9fd3ae03-a7ed-40f8-87be-0799bd39fd81`, `cd64429c-878c-4378-b72c-016aa15acfe1` |
| School staff ROI overlap | `eb7c1a8a-eb8e-41d0-9a97-1a2c9ffa7516`, `a05832e9-abf3-4096-861a-1be09fbb8fbd` |
| Service enrollment overlap | `34ab1793-9ffe-41e2-be2a-badec5d9e0c1` |

These are repaired as one reviewed workflow:

- **Required keeper identified before submission.** The preview inventories immutable school appointment links, finalized intake records, signed notes, and clinical claims. When only one chart contains this evidence, the UI requests a fresh comparison with that chart as keeper before asking for confirmation. It explains the choice and prevents selecting a conflicting keeper. The apply transaction independently verifies the required keeper; a stale or incompatible request cannot rewrite protected evidence. Older school care status and newer update work still follow the existing reconciliation rules regardless of the keeper's ID.
- **Explicit link when both histories must remain.** If protected evidence is present on both school charts, the controller offers **Link original school charts**, using the existing client chart identity and switcher workflow. Staff must verify identity and a valid birth date, confirm the link, and submit the reviewed token. The link rechecks locked identity details, preserves both active charts and their original appointments/documents, and retains compatible guardian access through the existing guarded linking operation. Linking keeps separate care and paperwork histories; it does not claim to physically merge them or overwrite their statuses.
- **School mode comes from authorized database records.** The server recognizes eligible same-agency school pairs even when directory rows or older callers omit the school flag. Active school affiliations also establish school context. A same-full-name pair at the same school can be reviewed with one missing DOB, using the valid DOB on the other chart and explicit source verification. Existing initials-based school rules remain. Conflicting DOBs, different complete legal names, missing verified DOB on both charts, or an invalid cross-agency identity still require correction; no unrestricted forced merge was added.
- **Staff ROI overlaps reconcile conservatively.** Matching school/staff rows coalesce onto the keeper using the narrower access level and retaining any inactive/revoked state. Receipt/grant/revocation actors and dates are retained from existing evidence; the merge creates no consent or broader permission. Source rows remain on retained source charts when overlapping. Unique access rows move with their original grant attribution. Both before-images and the chosen result are recorded in an append-only reconciliation event. Staff access changes invalidate the school review token.
- **Services and providers move once.** The generic reference mover no longer tries to bulk-move providers, service enrollments, or staff access after their dedicated reconciliation. Matching service enrollments retain the older school care settings; additional service/provider contexts remain. Both prior enrollment states are audited. Historical service episodes retain their original enrollment IDs, including when both charts contain episodes with the same end date. Ordinary clinical merges retain their existing policy-conflict checks and recovery behavior.

School snapshots include protected evidence and staff access. Source charts, document signatures/encryption contexts, and original audit events remain retained by the established merge/link paths. No migration or batch production reconciliation is performed by this branch.

## Validation

- Affected backend suite: **99 passed**, seven files. Real disposable MySQL tests cover controller-level school detection without a browser flag, same legal name with one DOB missing, either appointment keeper, safe linking when both have immutable histories, explicit verification and stale link rejection, unique/overlapping staff access and revocation, service/provider collisions with either keeper, historical episodes sharing end dates, claim identity retention, and all overlap classes together with paperwork and imported records.
- Late-failure regression verifies task, paperwork, staff-access and enrollment rollback, preserving original states and timestamps.
- Additional native SQL clinical merge and provider plan suites: **13 passed**, two files. Verify ordinary clinical service policy checks, signed document retention, treatment plans per author, dated provider defaults, and durable transaction recovery.
- Frontend affected suite: **45 passed**, four files. Includes automatic required-keeper comparison, server-recognized school mode with missing directory type, protected-history linking confirmation/token, retained histories, error feedback, paperwork and Client Management setup.
- Node identity/duplicate utility tests: **25 passed**. New cases cover same-name school pairs with one missing DOB and database-confirmed school context, while preserving conflicting-identity rejection.
- **182 tests passed in total. No final test failures or skips.**
- Production Vite bundle: **passed**, 7,739 modules, 1m32s, all five existing entry points plus a temporary browser fixture. Used shared existing dependencies and a verified clean public asset directory without duplicating its large asset tree. Existing large-chunk warning remains.
- Compiled Chrome fixture: **four cases passed**, keeper selection and protected-history linking at 1280×720 and 390×844. Verified confirmation is required, keeper and source IDs are correct, staff revocation is shown, link verification tokens are submitted, and each workflow completes. Six comparisons/four synthetic submissions; zero runtime errors. Isolated temporary browser profile, external requests blocked, no application login.
- JavaScript syntax checks and `git diff --check`: passed.

An initial SQL suite run had one fixture failure because adding the real appointment context column exposed an existing positional `INSERT`. Naming its columns fixed the fixture; the complete affected suite then passed. No application failure remains from that run. No repeated build was needed after validation; the final backend-only history retention adjustment was retested in both SQL suites.

Commands used for the primary suites:

```sh
EVIDENCE_TEST_SOCKET=<disposable-local-socket> node frontend/node_modules/vitest/vitest.mjs run --config backend/vitest.school-reconciliation.config.js
node frontend/node_modules/vitest/vitest.mjs run --config frontend/vitest.school-reconciliation.config.js
node --test backend/src/utils/__tests__/clientNameDuplicate.test.js backend/src/utils/__tests__/identityHygiene.test.js
```

The additional 13 SQL cases used a temporary Vitest config with the same backend root/alias/environment and only `clientClinicalMerge.mysql.test.js` and `providerPlanMerge.mysql.test.js`, setting `NARRIVA_MYSQL_SOCKET` and `PROVIDER_REFERRAL_TEST_SOCKET` to that same disposable socket.

Not run: unrelated repository-wide suites, full static-site packaging via `npm run build`, production log lookup for these new references, or authenticated production merge/link testing. Validation used synthetic data and a synthetic local support actor. No production application/data access, user impersonation, superadmin session, fabricated credential, production mutation, or deployment action was used.

## Release requirements

No new migrations, configuration, secrets, dependencies, or backfill. Existing chart identity and school reconciliation migrations are already in the base; do not rerun historical migrations for this patch.

The separate release chat must integrate the feature and release the paired backend/frontend through the established process. A fresh comparison is required after release because review snapshots and link tokens changed. An authorized staff member should verify the displayed keeper and older care status, review paperwork/service/staff-access results, then confirm. When both charts contain protected histories, the displayed operation is explicitly a link and both histories remain separately available in the chart switcher.

The implementation chat only commits and pushes its feature branch. It does not merge main, deploy, trigger/cancel deployment workflows, or modify production data. Its temporary SQL database, browser fixture/profile, dependency links, build output, logs and checkout are removed once the exact pushed commit is retained on the named branch.
