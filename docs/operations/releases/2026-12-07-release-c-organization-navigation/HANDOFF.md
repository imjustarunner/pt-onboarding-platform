# Release C organization-navigation correction

The final selection of organization 450 now survives an older response for 453. The local Chrome run reproduced the held sequence starting from Messages and checked the displayed organization, persisted choice, branding and actual Settings link. Production promotion still depends on the coordinator’s authenticated, zero-traffic retest.

| Source | Commit |
| --- | --- |
| Serving application at the hold | `03299116e69b380a3008a4276c04ae3a2a3f0540` |
| Held runtime candidate | `878a017307b57aee1d997812d9347d4b3d413ee4` |
| Validation parent on `codex/conversa-release-c-retest-20261207` | `6e252a1aa20201116b47fe9f572d636c21d7a0e9` |
| Corrected implementation on `codex/release-c-organization-navigation-20261207` | `7253885f9104beb411dcb78779f2bf44df062794` |

## Cause and changed files

Vue Router can cancel navigation while an asynchronous guard is waiting. Its cancellation does not undo writes made inside that guard or inside Pinia. The old slug response could restore 453 after the user chose 450. A second click on an already displayed route could also skip its guard entirely.

| Paths under `frontend/src/` | Change |
| --- | --- |
| `utils/organizationNavigation.js`, `store/agency.js` | Explicit choices invalidate pending work immediately. Route work also captures the actor and login visit. |
| `router/index.js` | Check current navigation before applying organization context or continuing dependent redirects. Restore branding when a superseded switch touched it. Skip page-view side effects on unsuccessful navigations. |
| `store/organization.js`, `store/branding.js` | Share transport for matching lookups while checking each waiter before writing organization context, CSS, portal metadata, caches or errors. Direct replacement and clear invalidate pending writes. |
| `components/AgencySelector.vue`, `AppWorkspace.vue`, `services/workspaceNavigation.js` | Treat explicit switch-back as a navigation even on the displayed scoped URL. Protect delayed nested organization hydration, initial branding and cross-host handoffs. |
| `router/__tests__/organizationNavigation.race.test.js`, `store/__tests__/organizationResponses.test.js`, `services/__tests__/workspaceNavigation.test.js` | Exercise real selector, route guards and stores against deferred responses, explicit clears, a new login visit, and a superseded cross-host handoff. |

The correction adds no backend, schema, queue, composer, unread-count or permission-policy changes. Use the two commits below to obtain the entire implementation patch.

```sh
git diff --find-renames 6e252a1aa20201116b47fe9f572d636c21d7a0e9 7253885f9104beb411dcb78779f2bf44df062794
```

## Validation

| Check | Result |
| --- | --- |
| Coordinator’s original guard fixture | Both original tests failed again against their frozen serving B and held C bodies. The same delayed lookup and final assertion passed against the single corrected guard body. |
| Mounted selector, actual guards and Pinia | Separate delayed slug and delayed branding cases passed. Each awaited successful final navigation and failed older navigation, observed agency writes, verified the CSS primary color and resolved the Settings link. |
| Node 22.12.0 preservation suite | 216 passed in 23 files, zero failures and skips. Includes SchoolCareBridge, partner workspaces, Plotline named companies, organization defaults, Settings, branding, composer draft isolation, mobile receipts and unread counts. |
| Frontend production-mode build | The full `npm run build` command in `frontend/` passed, including public-site assembly. The local build used the default same-origin API base and recorded the corrected frontend commit plus the held backend build ID. Use the coordinator’s release configuration for image packaging. |
| Headless Chrome on built assets | Three passed, zero uncaught page errors. The support fixture repeated the exact Messages route from the hold. The other two cases started on the already displayed dashboard. All ended with selected and persisted organization 450, its palette and a Settings link scoped to 450. Following it preserved the existing role rules. The support fixture returned to 450’s admin landing and the synthetic tenant administrator entered 450’s Settings. |

The Chrome harness intercepted all browser traffic, served assets from the local build and returned synthetic membership and session data. It exercised no real application identity, backend session or provider transport. Earlier fixture failures and per-file counts are recorded in [validation.json](validation.json).

Run the following from the application checkout with its dependencies installed. For a system Chrome installation, set `CHROME_BIN` to its executable path.

```sh
cd frontend
node node_modules/vitest/vitest.mjs run --maxWorkers=4 organizationNavigation.race organizationResponses organizationSelection.release AgencySelector.workspace workspaceNavigation WorkspaceNavigation settingsDestinations organizationTypes workspaceDestination schoolAgencyWorkspace SchoolCareBridgeAgencyWorkspace PlotlineNamedCompany schoolCareBridgeTenant brandingDedicatedHost workingOrganization plotlineApplicationRouting draftIsolation communicationsCounts MobileMessages conversaReadContext
cd ..
node docs/operations/releases/2026-12-07-release-c-organization-navigation/verify-browser.mjs .
```

## Artifact reuse and promotion gate

The implementation’s 9,410 backend runtime inputs matched the coordinator’s SHA-256 manifest byte for byte. The backend and frontend dependency manifests and Docker recipes also matched. Independently walking the 2,198 scanner inputs reproduced source fingerprint `b710885697c0acb94eff71c6c75c520604c1304bd025db92ba5c6ed2d4ab23b4`. The following previously built artifacts remain eligible for reuse.

| Artifact | Immutable digest |
| --- | --- |
| Held backend | `sha256:e6c74c67fed13e4d82153d20524b51e941885b0a208a2063d268d67533781531` |
| Release C scanner candidate | `sha256:08913ed3336febacf429382709d732434e289ce70103c7f8d7e7d7cafa79afed` |

Stage the corrected frontend against the fingerprint-matched backend at zero traffic under the held receipt. Verify paired build identities. Repeat the rapid switch from Messages as scoped QA support, then check the selected organization, Settings scope, Plotline returns, tenant feature restrictions and the existing composer/account privacy cases. Keep queued and uncertain messages intact. The coordinator owns staging, scanner activation, promotion and monitoring.

The held ledger already records 1939, 1940, 1942–1945 and clinical 049. This correction requires zero migrations. Keep 1941 unapplied, the projection worker gated and read-time email synchronization active. All broader findings retain their held-receipt dispositions.
