# School merge task reference repair

Branch: `codex/client-merge-server-repair-20261202`.
Base: `f769e9e51667c2865e560d3d3a95efd95f523a2f` (`origin/main`).
The implementation chat's final handoff supplies the full pushed commit SHA.

Awaiting the separate release chat. Not deployed.

## Cause and repair

The owner reported another failed school client merge with request reference `f33c6444-1616-47fc-81bf-c9333111626e`. The approved, scoped diagnostic read found `ER_TRUNCATED_WRONG_VALUE` at `schoolClientReconciliation.service.js:165`, the task-reference update within the merge transaction. Synthetic SQL tests reproduced the exact failure, `Truncated incorrect INTEGER value: 'null'`, with either chart kept.

The old query converted every task metadata `clientId` value in the agency to an unsigned integer. JSON nulls and unrelated nonnumeric values therefore caused strict-mode MySQL to abort a valid client merge. The public error response correctly withheld SQL details but could only display the generic failure.

The repair compares JSON values directly against the source chart's numeric ID and its legacy canonical string representation. Only exact source references within the authorized agency move to the keeper. Nulls, missing IDs, unrelated strings, padded strings, fractional IDs, booleans, arrays, objects, keeper references, and other agencies' tasks remain untouched. Nested metadata and other task fields are preserved. Task updates remain in the existing merge transaction and roll back with a later failure.

No changes to merge identity checks, keeper/update choices, older school care status, paperwork reconciliation, document retention, guardian access, treatment plans, or frontend behavior. Both charts' document retention continues through the existing reviewed merge.

## Validation

- Two new real MySQL regression cases failed against the old code at the exact reported code location, then passed with the repair. Cases exercise both keeper directions and 18 heterogeneous task records plus the existing import task, including numeric and legacy string references, SQL/JSON nulls, and another agency.
- Final affected backend suite: **82 passed**, seven files, **zero failures or skips**. Includes school reconciliation, both keeper choices, paperwork, enrollment/guardian permissions, affiliation retention, signed-record guards, private-file encryption contexts, two-schema transaction rollback, and bulk provider assignment regressions.
- Extended the existing late-failure test to verify every task's metadata and timestamp roll back unchanged.
- JavaScript syntax check and `git diff --check`: passed.

```sh
EVIDENCE_TEST_SOCKET=<disposable-local-mysql-socket> node frontend/node_modules/vitest/vitest.mjs run --config backend/vitest.school-reconciliation.config.js
node --check backend/src/services/schoolClientReconciliation.service.js
git diff --check
```

Validation used an isolated, socket-only MySQL 9.5 instance, synthetic charts, and the fixture's synthetic support actor. No production application identity was used. The initial filtered reproduction deliberately failed two tests and excluded 80 others by test name; the final complete affected suite passed all 82. No unresolved validation failures.

Not run: frontend tests/build/browser tests, unrelated repository-wide suites, a production merge, or production record-level verification. This patch changes only backend SQL and its tests. No dependency installation or large build was needed.

## Scoped production diagnostic receipt

- Owner explicitly approved a read-only log lookup in this chat on December 2, 2026 (America/Denver), after the AGENTS.md access requirement was explained. Scope: only the two supplied request references in `ptonboard-dev/us-west3`, `onboarding-backend`, extracting diagnostic codes and code locations while excluding client data, SQL values, and secrets.
- Actual execution identity: the established Google Cloud IAM login `michael@plottwistco.com`. No application session, superadmin identity, token, or human application audit actor was assumed.
- Read session completed before 19:49 MST. Three request audit entries for the first reference and 22 stderr entries bounded to that request's instance and approximately 19:41:44.56–19:41:45.72 MST interval were inspected through an in-memory sanitizer. The decisive error and merge stack location matched the local reproduction. Raw log messages and SQL parameters were not printed or saved.
- The screenshot's second reference, `b084c217-35c0-4137-892c-7517d05a24d`, had no matching entries in the bounded lookup; its precise cause was not independently verified.
- Production writes, application/data mutations, and deployment actions: zero. No temporary IAM grant or application credential was created, so none required retirement. The request-scoped diagnostic operation is complete.

## Release requirements

No new migrations, configuration, secrets, dependencies, or data backfill. The branch is based on main with the previously integrated school merge and paperwork repairs. Release this backend fix through the separate release chat's established paired backend/frontend process; frontend source is unchanged. A normal authorized staff member should open a fresh comparison and retry the reviewed merge after release.

The implementation chat does not merge main, deploy, trigger/cancel deployment workflows, or retry merges against production. Its disposable SQL database, dependency symlinks, logs, and temporary checkout are removed once the pushed commit is retained by the named feature branch.
