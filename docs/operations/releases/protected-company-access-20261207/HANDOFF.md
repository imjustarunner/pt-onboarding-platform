# Protected company access after the Package 08 rollback

**Implementation** `0eada0a3621e4fa6bc2a9d1bd5ade8994fe0ce3c` on `codex/protected-company-denial-20261207`. Parent and verified remote main were `eae99e51622367b30fb53c1c61c21e2a2f92304e`. The coordinator's rollback and original health records remain the production baseline.

## What caused the errors

The serving backend called `scopeAgencyRequest` from `finishAuthentication`. A null access profile at the former line 76 produced HTTP 403 with the message “You do not have active access to this company.” The global error handler sent the exception, stack and details to stderr. This made an ordinary policy refusal appear in the backend ERROR count. The same null could also represent an incomplete schema read. The original signature alone cannot distinguish the two. A count of log entries cannot be converted into a count of denied people or requests.

| UTC observation on December 7, 2026 | ERROR entries | Matched signature | Request-log 403s | Signature entries with a trace |
|---|---:|---:|---:|---:|
| Candidate 15:06:17–15:16:17 | 15 | 15 | 106 | 0 |
| Restored 15:24:26–15:29:57 | 8 | 7 | 37 | 0 |

All 143 HTTP 403 request records carried trace IDs. Two candidate signatures overlapped one 403 interval each. Timing alone cannot establish a join. The eighth restored error remains unclassified. None of these figures identifies a particular company, person, client build or membership state. Package 08 and the restored release used the same backend image per the original receipt. Git confirms identical source for the scoper, authentication, access policy service, membership catalog, audit middleware and global error handler across the two builds. The candidate also recorded zero 429/5xx responses.

| Proposed explanation | Disposition |
|---|---|
| Backend operational classification | Reproduced on the restored source. The actual error handler logged a fully evaluated policy denial as an operational error. The same code also fails closed on incomplete lookups. |
| Old window or incorrect frontend context | Reproduced a specific caller difference. For a presence link targeting synthetic company 22 while the saved company is 11, the restored request helper supplies header 11. The Package 08 helper supplies 22. At the actual Express router's authentication layer, the route parameter is unavailable on both versions. A separate actual-scope regression demonstrates the resulting 403 when the header's company is disabled or its membership was withdrawn. Which frontend made the production requests is unknown. |
| Saved login or working organization | Source and 25 frontend cases cover a prior user's selection, per-person persistence, authorized direct links, disabled memberships, fresh login and delayed organization responses. The normal staff login token contains user, email, role and session, so some requests genuinely reach the backend with no company target. No persistent login corruption was established. |
| Inactive company or membership | A stale header for a disabled company, a revoked membership with no other grant, and a principal with no current grant reproduce distinct denials. Active direct, explicit platform, managed billing and specialized workspace paths retain their existing authorization tests. |
| Server-selected default | Reproduced in disposable MySQL. The real membership catalog returns an active affiliation in a disabled default company alongside a distinct active company. The original scoper picked the disabled row even on a read with no supplied target. The corrected scoper consults current policy before using the sole direct alternative. |
| Missing schema or database fault | Controlled failures confirmed that an incomplete profile or billing relation read can also fail closed. An unexpected database error reaches the 500 path. The metadata contains no causal link from these conditions to an individual production event. |

## Correction and boundaries

**Implicit reads.** A GET or HEAD with no supplied target first checks the existing default through the ordinary access policy. Only a confirmed disabled company permits a second lookup. There must be exactly one eligible alternative, it must be a direct company in the catalog, and its present organization type, active direct membership and effective permissions must pass current checks. A reactivated default still wins over its stale cached flag. A malformed explicit target, multiple alternatives, a write, a school-parent lookup or a virtual grant cannot trigger this switch. Explicitly selected authorized virtual grants continue to work. The change adds no query on an already successful default or explicit selection.

**Protected denials.** A completed policy evaluation emits a structured `agency_scope_denied` WARNING with an enumerated reason and scope source, available server-generated evidence request ID, and a format-checked Cloud trace ID when present. The trace is a correlation aid only. The public response keeps its existing 403 status and message. The structured event omits URLs, company and user identifiers, arbitrary headers and stack text. Audit-eligible requests continue through the existing append-only evidence path. The existing heartbeat audit exclusion still applies.

A schema-related null without a completed decision continues down the prior operational error path, including when the optional managed billing table is absent and the other lookups supply no grant. Unexpected faults, unrelated 403s with the same code, billing and legacy override denials, and the independent health gate retain their existing behavior. The patch changes five backend runtime files. Authentication, site selection, SQL infrastructure, audit storage, migrations, runtime configuration and frontend build inputs have no changes in the application diff.

## Source references

| Location | Relevant behavior |
|---|---|
| `backend/src/middleware/auth.middleware.js:39` and `backend/src/controllers/auth.controller.js:825` | Protected scope recheck and ordinary login token claims |
| `backend/src/models/User.model.js:2199` | Membership catalog SQL filters current employment separately from company activity |
| `backend/src/middleware/agencyAccessProfiles.middleware.js:30` and `:103` | Sole direct alternative and current-policy check |
| `backend/src/services/agencyAccessProfiles.service.js:45` and `backend/src/services/managedBillingAccess.service.js:6` | Completed policy decisions versus missing schema |
| `backend/src/utils/agencyScopeDenial.js:13` and `backend/src/server.js:1278` | Structured diagnostic and global production error handler |
| `backend/src/middleware/securityEvidence.middleware.js:20` | Existing evidence identity and completed responses |
| `frontend/src/services/api.js:282`, `frontend/src/utils/requestAgencyContext.js:5`, `backend/src/routes/presence.routes.js:25` | Old/new selection inputs and authentication before route parameters |
| `frontend/src/components/sstc/OnlineMembersPill.vue:173` | Existing caller of the named presence URL |

## Verification

| Final local run | Passed | Failed | Skipped |
|---|---:|---:|---:|
| Agency authorization and company-scoping Vitest suite, including 24 focused tests | 117 | 0 | 0 |
| Native agency policy and membership catalog, MySQL 8.0.44 | 16 | 0 | 0 |
| Security evidence, including 11 native MySQL and HTTP cases | 54 | 0 | 0 |
| NoteWorthy/Plotline scoping | 2 | 0 | 0 |
| Clinical error serialization | 5 | 0 | 0 |
| Frontend organization, login, session and navigation | 25 | 0 | 0 |

The native Node runner includes its parent test in the 16. Replaying the final 24 focused tests against the restored middleware, policy, billing lookup and global handler gave 17 passes and seven expected failures. These include the wrong default and actual production error classification. The paired source diagnostic independently reproduced the old versus Package 08 headers. The final checks used Node 22.16.0. Syntax checks and `git diff --check` passed. Development and failed fixture attempts are recorded in [validation.json](validation.json). No live browser or production account was used.

Run from the repository root. Use the existing Node 22.16.0 environment and disposable fixture entry points. The native access fixture creates its own test database and must use a dedicated local MySQL instance.

```sh
git diff eae99e51622367b30fb53c1c61c21e2a2f92304e 0eada0a3621e4fa6bc2a9d1bd5ade8994fe0ce3c
node --experimental-vm-modules docs/operations/releases/protected-company-access-20261207/replay-presence.mjs
(cd backend && SKIP_DB_CONNECT=1 node ../frontend/node_modules/vitest/vitest.mjs run --config vitest.agency-access.config.js)
(cd backend && CI=true AGENCY_ACCESS_TEST_MYSQL_PORT=33326 SKIP_DB_CONNECT=1 node --test src/services/__tests__/agencyAccessProfiles.mysql.test.js)
(cd backend && CI=true RECOVERY_TEST_MYSQL_HOST=127.0.0.1 RECOVERY_TEST_MYSQL_PORT=33326 SKIP_DB_CONNECT=1 node ../frontend/node_modules/vitest/vitest.mjs run --config vitest.security-evidence.config.js securityEvidence)
(cd backend && SKIP_DB_CONNECT=1 node ../frontend/node_modules/vitest/vitest.mjs run --config vitest.noteworthy.config.js noteworthyAgencyScope)
(cd backend && SKIP_DB_CONNECT=1 node ../frontend/node_modules/vitest/vitest.mjs run --config vitest.draft-concurrency.config.js clinicalDraftErrorSerialization)
(cd frontend && node node_modules/vitest/vitest.mjs run requestAgencyContext agencySession workingOrganization loginWorkspace organizationNavigation)
```

## Release handoff

The candidate application was `55c70cd1f55c50bdc7d8b0a60e13734c48c1cfa7`. The coordinator restored build `90ebe6c888e059e93bf1ecc866f51bfbdf5ac6f7` on backend revision `onboarding-backend-rb90ebe6c888e0-20261207` and frontend `onboarding-frontend-codex90ebe6c888e0`. These are the recorded rollback identities. This investigation read only the two historical windows in `ptonboard-dev/us-west3/onboarding-backend`. The approved operator read returned timestamps, status, latency and trace/span metadata through a field mask. Production writes, new IAM grants and application sign-ins were zero. The original rollback evidence remains intact.

The performance branch `2991a4775aafb7b45ecbeb24e61d064066514710` has one textual merge conflict with this application commit, in `backend/src/services/agencyAccessProfiles.service.js`. The coordinator should retain its parallel lookup, cached schema readiness and cached profile behavior together with this patch's denial reasons, failure propagation, direct-alternative condition and managed-billing schema signal. Validate the combined source with both owners' affected suites. The Git preview left both branches untouched.

For a release containing this correction, rebuild the affected backend and check the exact-source CI and scoped acceptance. Reuse other artifacts only after their input fingerprints match. Check that a denied synthetic request retains its 403 and audit outcome and that its warning can be correlated. Use a new, unmodified operational window, including the existing ERROR, 429/5xx, memory and SQL thresholds. The original SQL samples were 96.86% and 82.18% on the candidate, and 93.47% and 94.87% after restoration. The independent requirement is **each** fresh sample below 85%. SQL headroom, the unmatched restored error and production verification remain open. All previously held release conditions remain with the designated coordinator.
