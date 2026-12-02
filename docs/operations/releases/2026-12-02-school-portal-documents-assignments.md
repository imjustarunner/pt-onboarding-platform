# School portal documents, assignments and appointment dates

Implementation handoff dated December 2, 2026. Awaiting the separate release chat. Not deployed.

Branch: `codex/school-portal-documents-assignments-20261202`

Base: `origin/main` at `7d4d80028638a20d49f2008dc29c6f641f722308`. The implementation chat supplies the full pushed tip SHA with this handoff. The existing main checkout and its unrelated changes were preserved.

## Changes

- SchoolCareBridge portal routes, dedicated hosts and mounted school workspaces use the existing SchoolCareBridge icon in the global loading overlay, including before tenant branding finishes loading.
- Backoffice staff can correct the current, unprocessed school upload with **This is a supporting document → Save as supporting document** in the paper processing screen. The private file check must pass first. The correction retains the file, draft, prior review metadata and original audit events. It closes the mistaken processing task as overridden, appends task/client/request audit records, and makes the file available in Documents. It neither records consent nor completes enrollment. Completed consent reviews cannot be reclassified through this action. Retained packet notifications explain where to find a corrected file.
- The legacy client profile shows removal for a primary school and uses the existing agency-scoped school removal transaction. Removing the last primary school returns the chart to its agency and clinical type, clears school-specific defaults and roster assignments, and retains agency membership. Program removal continues retaining agency care, provider and service identities.
- Both removal paths now write a non-null history destination. Strict MySQL reproduced the prior `client_status_history.to_value` constraint error before the corrected removal succeeded.
- Appointment summaries authorize charts with at most six concurrent checks. The frontend requests dates independently from unread message counts, limits concurrent batches to two, publishes each completed batch immediately, and labels pending/unavailable results explicitly. Existing per-chart access and provider/agency restrictions remain in place. Production elapsed time has not been measured.

## Validation

Node 22.12.0; installed dependencies reused without an install.

- Backend: **180 passed, zero failures, zero skips**, 14 files. Includes six real MySQL tests using an isolated local socket and strict history schema, plus classification, permissions, ROI, private-reader, task-history and rollback coverage.
- Frontend: **87 passed, zero failures, zero skips**, eight files. Covers branding, primary-school removal for Support, classification success/failure/completed-review guards, corrected document visibility, progressive appointment batches, stale responses, authorization omissions and partial failures.
- Application production build: all five configured Vite entries passed using a 12 GiB Node heap. Public assets were read from an existing clean checkout at the same base commit; copying the 673 MiB public directory into the disposable output was disabled. Output was 61 MiB. Vite reported its existing large-chunk warning.
- `git diff --check`: passed.

Commands from the repository root:

```sh
HUB_SCOPE_MYSQL_SOCKET=<isolated-local-test-socket> node frontend/node_modules/vitest/vitest.mjs run --config backend/vitest.school-portal-fixes.config.js
cd frontend
node node_modules/vitest/vitest.mjs run --config vitest.school-portal-fixes.config.js
```

Earlier attempts failed on the sandbox's local-socket restriction, missing sparse-checkout static assets, test-fixture/expectation mismatches, and Node heap limits at the default and 6 GiB sizes. These were resolved before the passing runs above. The successful build used a temporary config overriding only the public asset directory and public-copy option; that config is not part of the feature.

Not run: full `npm run build` static-site packaging, full repository-wide suites, authenticated browser tests or live production verification. The release coordinator must run the established combined-release checks and complete normal packaging. The owner/support user must verify the affected records through ordinary sign-in after release.

## Release requirements and follow-through

No new migrations, environment variables, background jobs or automatic production data repair. Existing document metadata, task audit, client history and assignment tables are used. Release backend and frontend together through the separate release coordinator's established paired process.

After release, authorized staff should open the mistaken upload, finish its file check if pending, save it as a supporting document and open it from Documents. Verify school/program removals on the affected profile and appointment dates on the roster. This branch does not alter the existing uploaded schedule or any other production record automatically.

No application identity, superadmin session, production credentials or production data were used. Only synthetic local fixtures were written. No main merge/push, deployment, deployment dispatch or deployment cancellation was performed.
