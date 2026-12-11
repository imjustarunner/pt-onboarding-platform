# Signed-note and directory retest

The reproduction build is `537783e5d`. The four corrections start at main `55eaa482e`. Use the commit pinned in the handoff for both backend and frontend. This package has no deployment migrations or new configuration. The history investigation is read-only. It does not require a historical backfill to run the regression tests.

## Run the isolated checks

Use Node 22.12 or later in the 22 series, npm, and a disposable local MySQL instance. The package includes the actual application components, controllers, and migrations. The browser component tests mount the Vue pages and control their network responses. The HTTP tests run Express and perform real MySQL transactions using synthetic records. Run from the directory containing both `frontend` and `backend`.

```sh
npm ci --prefix backend
npm ci --prefix frontend --ignore-scripts
frontend/node_modules/.bin/vitest run --config frontend/vitest.signed-note-qa.config.js
frontend/node_modules/.bin/vitest run --config backend/vitest.signed-note-qa.config.js
```

The following commands create a fresh local database for the HTTP and scheduling tests. Both suites manage their own test schemas. Use an unused port and a new container. These suites require no production configuration or application credentials.

```sh
docker run --detach --rm --name aw-signed-qa-mysql \
  -p 127.0.0.1:33491:3306 \
  -e MYSQL_ALLOW_EMPTY_PASSWORD=yes -e MYSQL_ROOT_HOST=% mysql:8.0
until docker exec aw-signed-qa-mysql mysql -uroot -e 'SELECT 1' >/dev/null 2>&1; do sleep 1; done

export SKIP_DB_CONNECT=1 SKIP_CLINICAL_DB_CONNECT=1
export AURICWELL_SIGNING_TEST_MYSQL_URL=mysql://root@127.0.0.1:33491
export SCHEDULING_TEST_MYSQL_PORT=33491
export CLIENT_CHAT_ENCRYPTION_KEY_BASE64=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=
frontend/node_modules/.bin/vitest run --config backend/vitest.progress-note-date-mysql.config.js
frontend/node_modules/.bin/vitest run --config backend/vitest.shared-note-scheduling-release.config.js backend/src/services/__tests__/scheduling.mysql.test.js
docker stop aw-signed-qa-mysql
```

Expected test totals are 55 frontend, 39 backend, nine HTTP/MySQL, and 46 scheduling/MySQL. The MySQL commands require the database to be running. A skipped MySQL suite is an incomplete run.

## Independent acceptance checks

Use the matching frontend and backend in an isolated QA instance with synthetic records. Each human tester signs in under their own assigned role. The automated suite above supplies its own fixtures and can run without a hosted QA instance.

| Fix | Retest in the application | Expected result |
| --- | --- | --- |
| Signed-note billing history, `3e730ea3d` | As the owning test provider, open a synthetic signed, nonbillable canceled 90791 booking from the historical fixture. Load the billing chart and run the note diagnosis check. Inspect the note and its revision count. Separately create a fresh cancellation in the test fixture. | Both billing reads return 200. The canceled booking contributes no completed intake. The original remains visible with its history warning. Reading it creates zero revisions. The new cancellation has a nonbillable original revision. A billable note lacking approved history remains on hold. |
| Viewing a signed note, `b73c5289e` | Save the fixture's assignment and queue state. Open the same signed note by its direct link and by its queue entry. Monitor the network through opening and refreshing the note library. Compare the saved state afterward. | No claim-unassigned POST or work-queue PUT fires. A read-only queue load performs no reconciliation. Assignments, queue membership, and stored queue state are identical. |
| Office Review, `b3b84882b` | As the QA admin, select Cedar Grove Counseling Office — DEMO, Office #101, then Review. Repeat with an empty room. In the isolated fixture delay the summary past 15 seconds, then restore the response and select Retry. Switch buildings during a read. | The selected scope shows bookings or “No bookings to review.” A stalled read shows an error and Retry. A late result from the former scope cannot replace the current view. The existing personal booking scope still applies. |
| Client Management, `7568fe504` | With Hide QA / demos selected, open the directory with a mixed fixture, then with demos only. Select All records. Delay the directory response beyond 15 seconds, restore it, and select Retry. | Matching clients appear. A demos-only fixture yields an empty state that names Hide QA / demos. Switching to All records sends a fresh request and includes the demos. Pending/error screens do not show a settled count of zero. Retry uses the current filters. |

The production release coordinator owns promotion and deployment. Existing reviewer, payroll, and unrelated-clinician role acceptance can be run in their own isolated sessions. The focused automated checks above exercise the four reported defects.
