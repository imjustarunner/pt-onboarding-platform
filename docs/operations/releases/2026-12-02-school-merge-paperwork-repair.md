# School merge paperwork repair — release handoff

Branch: `codex/school-merge-paperwork-repair-20261202`.
Base: `33af752daf1f27b24570b4e3f01ebbd5714ef13b` (`origin/main`).
The implementation chat's final handoff supplies the full pushed commit SHA.

Awaiting the separate release chat. Not deployed.

## Problem and resulting behavior

The reported `POST /api/clients/merge` returned 409 with “Both charts contain overlapping paperwork items.” Reference: `64793590-2677-4145-ad07-1cb95cb8db29`. Document Status seeds the same checklist categories on multiple charts; changing every source row's client ID violated the checklist's `(client_id, paperwork_status_id)` unique constraint. Two synthetic SQL cases reproduced the exact error before this repair.

School reconciliation now copies a combined checklist onto the keeper. The selected update chart supplies overlapping categories, and categories present on only one chart are retained. The preview shows each resulting Needed/Received state and its source chart. The existing update-source selector also controls this choice. This works with either chart kept, while older school care status, provider, school links, and imported update work continue through the existing reconciliation logic.

The merge preserves actual receipt timestamps and original receipt actors, including null values. It recomputes the reporting rollup from the resulting checklist without inventing receipts. Needed items on the selected update chart remain needed. Original source checklist rows and all original paperwork history events stay on their charts. A new `school_paperwork_reconciliation` event records both original checklist snapshots and the reviewed result using the actual signed-in merge actor. No historical audit event is rewritten.

Checklist content and its agency catalog are included in the school review token, then locked and verified within the existing merge transaction. An edit after review, even with unchanged row counts, requires a fresh comparison. Foreign or unavailable categories are rejected. A later merge failure rolls back checklist changes and the new reconciliation event along with the rest of the merge. Existing identity, signed-record, guardian-permission, and other linked-record safeguards remain in force.

Merge and comparison failures now appear in a sticky alert at the top of the panel. The alert receives focus and scrolls into view, retains the server's message, includes a valid response request reference, and provides Refresh comparison when a preview exists. The failed review remains open.

## Validation

- Backend school reconciliation suite: **80 passed**, seven files, including real disposable MySQL 9.5 tests using the production checklist DDL and a synthetic local actor. Cases cover both keeper directions, explicit update-source overrides, unique categories, pending/completed/single-item rollups, unchanged receipt attribution, retained source rows/history, stale review rejection, agency boundaries, and rollback after a late failure. Existing signed-document, encryption, two-schema transaction, affiliation, and provider tests also passed.
- Frontend school reconciliation suite: **41 passed**, four files. Includes conflict feedback, focus/request reference, preserved comparison, paperwork preview and source changes, and Client Management setup.
- Node identity and duplicate utility suites: **23 passed**.
- Vite production build: **passed**, 7,728 modules, 1m32s. All five existing application entry points plus a temporary browser fixture compiled. Used existing dependencies and a verified clean public asset directory without copying its large asset tree. Existing large-chunk warning remains.
- Chrome on the compiled fixture: **two viewport cases passed**, 1280×720 and 390×844, each with a long comparison and local synthetic 409 response. Verified visible focused alert inside the dialog, server message/reference, retained review, correct school merge payload, and refreshed comparison resetting confirmation. Zero browser runtime errors. Isolated temporary browser profile; external requests blocked; no application login or production APIs. Puppeteer emitted its existing headless-mode deprecation warning.
- JavaScript syntax checks and `git diff --check`: **passed**.

Final suites have **no failures or skips**. Earlier targeted regression runs intentionally failed against the old implementation and filtered out unrelated cases. The initial frontend run also could not resolve the sparse-excluded tracked `frontend/public/auricwell/mark.svg`; restoring that exact asset resolved it. A sandboxed disposable MySQL initialization crashed before initialization; initialization and tests succeeded with the approved local process/socket permissions. No production service or data was involved.

Not run: unrelated repository-wide suites, full `npm run build` static-site packaging, and production/authenticated merge testing. Static-site generators and public assets were unchanged. Production mutations and deployment are reserved by the owner for separate work.

Commands:

```sh
EVIDENCE_TEST_SOCKET=<disposable-local-mysql-socket> node frontend/node_modules/vitest/vitest.mjs run --config backend/vitest.school-reconciliation.config.js
node frontend/node_modules/vitest/vitest.mjs run --config frontend/vitest.school-reconciliation.config.js
node --test backend/src/utils/__tests__/clientNameDuplicate.test.js backend/src/utils/__tests__/identityHygiene.test.js
```

## Release requirements

No new migrations, configuration, secrets, dependencies, or backfill. This branch is based on main's existing school reconciliation and its previously integrated migrations, including `1911_school_client_reconciliation_document_context.sql`.

The separate release chat must integrate the branch and release the paired backend/frontend through the established process. Open a fresh merge comparison after release: existing school preview tokens intentionally expire because the snapshot now includes paperwork. A normal authorized staff member can then review the older care status, selected update source, and checklist before merging. No automatic production reconciliation or batch merge is included.

No production data was read or changed by this implementation, and no deployments or deployment workflows were triggered or canceled. Temporary database, browser profile, build output, and checkout are to be removed after the pushed commit is retained by its named feature branch.
