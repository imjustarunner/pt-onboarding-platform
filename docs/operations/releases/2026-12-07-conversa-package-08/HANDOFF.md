# Conversa Package 08 release handoff

**Feature branch** `codex/conversa-package-08-20261207`. **Release-candidate application commit** `94d9524efbbe13af5c5dea6c3ace22852a127a64`. Package 08 is a frontend change. It introduces no migration, backend dependency, runtime flag, background worker or production data operation. The final commit containing this document is the documentation tip. The archive manifest records both exact identities.

## Baseline and integration

| Revision | Role |
|---|---|
| `32d9858f722064357f3f0a7c79dc1343bb719c78` | Release C serving build supplied by the coordinator and independent acceptance report |
| `2565723b648e9bb1f6454f180fd9b85a422838be` | Fetched main used for baseline reconciliation |
| `90ebe6c888e059e93bf1ecc866f51bfbdf5ac6f7` | Published coordinated clinical candidate, descendant of main, selected as feature parent |
| `5e6c3db3b24d77d8f79686c27074d4e63ed62972` | Company resolution, feature gates, sender status, draft isolation, timeline recovery, logout and regressions |
| `98064fb7a87b5f5dd800442424ac34f1f195df01` | Native named Plotline dashboards and protection against delayed company activity, publications and continuation responses |
| `94d9524efbbe13af5c5dea6c3ace22852a127a64` | Suppress obsolete saved-company headers on public slug reads, cookie bootstrap and the sign-in flow |

Codex performed the implementation using the configured repository Git identity. The dirty primary checkout was excluded from source selection. Later clinical integration tip `397650a4fc63581620d6902c15acd7663ad0fa4f` has no conflicting change in a read-only Git merge calculation. The resultant tree was `da65233ba1888e544fe3b4fa2e0de5ff133ae1c1`. The computation did not move a branch or adopt the separate clinical migration. The coordinator can choose whether to take the three Package 08 commits onto a different approved baseline, then rerun the scoped tests on that result.

The performance engineer's unpublished work was inspected in place at base `8fab87109fdf26ad80667cc636fd9f171ee2b32b`. At inspection its changes on the three shared files applied cleanly in a `git apply --check` against Package 08. These files are `frontend/src/AppWorkspace.vue`, `frontend/src/composables/useDashboardNavigation.js` and `frontend/src/views/DashboardView.vue`. Preserve both the Package 08 tenant/capability predicates and the engineer's startup timing, deduplication, and year-status polling work during integration. The engineer owns backend unread snapshots, query costs and matched latency results. Recheck their published tip when available.

## Verification

- The full frontend build used Node 22.16.0 and the complete repository with the frontend application SHA embedded. Browser validation used Chrome 158.0.8127.108, synthetic accounts, actual compiled UI and intercepted APIs. No external request was forwarded. The backend identity supplied to the browser fixture is the Release C comparator. The coordinator must use the appropriate paired-build identities for promotion.
- The final combined frontend, login and clinical selection passed **651/651** on the final application commit. Earlier overlapping selections passed 394/394 and 264/264.
- Across the original MySQL 8.0.44 combined execution and two isolated reruns, **604 distinct backend cases passed**. The original execution reported 580 passes, one timeout failure and 23 cases skipped after beforeAll timeouts. Both registry cases and all 23 native family/email cases subsequently passed on the same disposable server under the original deadlines. The per-case register identifies each final result and its run. Node 22.16 with local MySQL 9.5 also passed the 594 non-attachment-gated cases. The attachment migration's target engine is MySQL 8. Earlier runner/version failures are retained.
- The three original Release C compiled-browser race cases passed. Two Package 08 browser personas exercised typed navigation, reload, disabled surfaces, independent authorized company scopes, Team Chat draft isolation and logout. The support fixture exercised offline recovery → queued receipt → native sent status. It also signed in through the named 450 password form with Maple 464 saved. The login request omitted the stale agency header, selected 450 and made no Maple billing or hydration request. See the browser JSON for the precise cases and results.
- The separate built marketing-site checks had **17 passes and two inherited screenshot provenance failures**. The current hashes of `HirePortalWorkspace.vue` and `HiringDashboardView.vue` match both Release C and the coordinated parent. The stored promotional examples already expect other hashes. No product screenshots or checks were rewritten to force a green result.

See `findings.md`, `inbound-email.md`, `held-message-recovery.md` and `validation.json`. The archive also includes actual Git patches and full changed source, both browser receipts and synthetic screenshots, per-case evidence, failed-run summaries, input hashes and the two source-versus-provenance comparisons.

## Coordinator verification and rollback

1. Compare the chosen promotion baseline with the three feature commits, especially the shared navigation files. Build the frontend for the verified paired backend. Run the Package 08 browser harness and the existing Release C organization-navigation harness on that artifact. Both accept a repository path; use the existing Playwright dependency and a local Chromium executable via `CHROME_BIN`. Optional `P08_EVIDENCE` writes synthetic screenshots.
2. On a normally authorized session verify the return from a standalone company to a Conversa-enabled company, direct reload and Settings, correct company IDs on requests, disabled-product silence, eligible global counts, and the six RC-D07 startup requests across representative role/capability combinations. The synthetic fixture validates what the browser requests. Production permissions, provider transport and historical mail are separate.
3. Coordinate normal paired promotion and monitoring under the established release process. For a frontend rollback, restore the previous verified compatible application pair through that process. No Package 08 schema or data rollback is required. Preserve migrations 1939/1940 and 1942–1945, the separate 1941 gate, read-time email synchronization, queue and attachment cutover guards, and N1/N2 family-reply corrections.
4. Keep RC-D02 historical recovery, RC-D08 platform performance, RC-D12 receiving trace/real email workflow, and field confirmation of RC-D07 open. No historical mail reingestion, release of held sends or production test communication is part of this handoff.
