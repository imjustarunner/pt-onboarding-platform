# Group 8 closeout feature handoff — November 29, 2026

Implementation-only request. Release integration and deployment belong to the separate release chat. No production application/data operations, deployments or main changes were performed.

Branch: `codex/transition-group8-megan-rachel-20261129`.
Base: `origin/main` at `06a9077230f56f8c51ccaa466e89129cf959986a`.

The ITSCO roster now explicitly assigns the existing active staff accounts for Megan Geil-Crader and Rachel Finch to Group 8, regardless of provider role or recent payroll activity. Legal names select the accounts; preferred names remain visible. Existing membership, status, archived/demo exclusions and request authorization still apply. Ambiguous duplicate active accounts fail with HTTP 409. No users, memberships, clients, permissions or payroll entries are created. Actual payroll totals are preserved, including zero when absent. Exclusion counts remain accurate.

With the supplied 37-person payroll roster, Group 8 contains Liz, Tracy, Megan and Rachel, while Groups 1–7 retain their membership. Unchanged groups retain checklist and acceptance evidence. Expanded Group 8 archives its prior shared evidence and needs renewed group acceptance; individual/provider and client checklist evidence remains intact. Original append-only events remain intact. Ranking keys include group membership and continue to reject stale group saves. A normal authorized signed-in save persists the refreshed snapshot.

Validation:

- `./frontend/node_modules/.bin/vitest run --config backend/vitest.transition-week.config.js`: 16 files, 208 tests passed.
- `./frontend/node_modules/.bin/vitest run --config frontend/vitest.transition-week.config.js`: 10 files, 53 tests passed. Repeated after the final UI wording change with the same result.
- `TRANSITION_WEEK_TEST_MYSQL_PORT=33891 ./frontend/node_modules/.bin/vitest run --config backend/vitest.transition-week-mysql.config.js src/services/__tests__/transitionWorkspace.mysql.test.js`: 1 file, 10 tests passed, against a disposable loopback MySQL 9.5 instance. Verifies actual SQL, exclusion rules, unchanged Group 1 completion, Group 8 inclusion, normal checklist saves, revisions, encryption and append-only events.
- `git diff --check`: passed.
- Initial local database attempts: sandboxed MySQL initialization crashed before creating the database; a sandboxed TCP test attempt failed with EPERM and skipped its 10 tests at setup. Authorized local retries completed initialization and all 10 tests successfully. No remaining failures or skips in the executed suites.
- Full production build, separate browser rehearsal, other native MySQL suites and live signed-in verification were not run. Existing frontend component tests compile the changed Vue component and exercise the 37-to-39-member roster, Group 8 navigation, client loading and checklist saves. No dependency installation or large build was needed.

Release requirements: integrate the feature branch and deploy paired backend/frontend through the release coordinator's established process. No schema migration, backfill, new configuration, secrets or access grants are required. The owner should verify Megan and Rachel appear alongside Liz and Tracy in ITSCO Group 8 through normal sign-in after release. Live account names and status have not been inspected or altered by this implementation chat.

Temporary sparse checkout, dependency symlinks and disposable database are removed after the branch is pushed and its exact remote commit is verified. Shared checkout changes remain untouched.

**Awaiting the separate release chat. Not deployed.**
