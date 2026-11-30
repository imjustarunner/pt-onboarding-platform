# Release handoff: one child, agency charts, and standing school places

Source branch: `codex/client-chart-switch-and-school-cutover-20261130`.
Base: `origin/main` at `6d2d3dcb633a1cb969df6ae390dd9e6e42ec7aeb`.

Implementation and testing only. The separate release coordinator owns integration and production deployment. No live clients, accounts, permissions, school dates or appointments were changed by this implementation chat. No application identity was assumed, and no production credentials or database were used.

## Owner's final requirements

- One child must look like one child under the parent's account, with two agency affiliations when applicable.
- School transition effective date: **November 30, 2026 for every named provider**, including Jade and Destiny. Their initially tentative Tuesday/Thursday dates were explicitly replaced with November 30.
- A school slot represents a standing client/provider/school/weekday place. The actual EHR schedule supplies session times. Old planning times do not constrain those appointments.
- Five assigned clients use five of six places even if a visit is canceled. Cancellation does not release a standing place. Release or transfer of that assignment is a separate intentional action.
- SchoolCareBridge needs the actual time, student name and duration, without billing codes or clinical details; a classroom slip can use that same minimal information.

The numbered list contains **24 provider names** (items 3–26), all retained in the preset:
Jessica Archuleta-Trujillo; Giovanni Franco-Diaz; Haley Colchin; Ryn Pantoya; Dayana F; Caitlyn S; Grace T; Paige T; Paige W; Danica; Lindsey; Mariela; Lily; Aunya; Megan; Glendy; Kate; Bobby; Mia; Jade; Oneisha; Kimi; Destiny; Tatainya.

## Changes

### One person, separate agency charts

The existing cross-agency merge links a reviewed person identity while preserving agency-specific chart IDs, billing and signed history. The screenshots' agency-chart links demonstrate that identity-link interface; this change does not destructively combine those charts or merge any additional live accounts.

The staff chart header now uses branded segmented buttons with an explicit **One client · agency charts** explanation. The parent overview receives identity tokens only for charts the guardian is already authorized to see. Its family cards and person count group those reviewed identities, never names, birth dates, phone numbers or shared guardians. One linked child has one card and branded affiliation choices. The header uses one person label and affiliation switches instead of presenting linked agency charts as separate children.

Selecting an affiliation keeps that chart's original client ID, agency, permissions, service context and API authorization. No record permissions are unioned. Unreviewed namesakes remain separate. Tests mount the actual parent view, switch between two linked agency charts and verify that the family still has one child card.

### Reviewed school-date batch

New authenticated staff routes:

- `POST /api/school-appointment-transition/batch/preview`
- `POST /api/school-appointment-transition/batch/apply`

A batch is bounded to 50 selected active providers in a practice the signed-in staff member administers. It derives only those providers' actively affiliated schools. The preview lists actual provider names, school pairs, existing dates and revisions, and readiness. The apply operation requires explicit review, checks the preview fingerprint and fresh permissions, and delegates each date to the existing schema/rollout/revision-checked save function. An earlier effective date stays active. Providers without a school are skipped. Failed pairs are reported individually; they are not marked complete. No provider login, self-scheduling permission, Google access, subscription, messaging consent or payroll setting is changed by this operation.

The EHR Transition workbench has **Set school transition dates for several providers**, with a **Select November 30 rollout names** preset. Names/full surname initials are suggestions only. Ambiguous or missing matches are displayed and not guessed; the operator reviews full names and IDs. This is intentionally practice-scoped, so a person working only in NLU must be reviewed there rather than being silently added to ITSCO.

**Live action remains pending:** after release, an authorized staff member must open EHR Transition, choose ITSCO, open the batch section, select the November 30 preset, resolve missing/ambiguous names, review the schools and save. Review NLU separately for applicable named providers there. The existing meeting automation was not repurposed for unrelated school or client writes. Do not infer that deploying this branch activates the dates automatically.

### Standing school places and actual EHR times

School imports now verify/link every school appointment, including a client without a previously occupied planning slot. A matching assigned weekday place is reused. Duplicate old planning entries resolve deterministically; an exact time is preferred when present, but a mismatched or absent old time does not block the actual EHR time. The calendar time is not rewritten from the planning grid.

An eligible assigned client can reserve an empty place on the matching provider/school/day. The link transaction locks and claims it, records the actual staff actor, appends place history, fills a previously unset standing weekday, and updates available-place counts. It does not take another client's place or overwrite an existing different standing day. Full days or a different day assignment produce an actionable review/add-place message. Selecting an existing standing slot for a one-off visit retains its original planning weekday.

Capacity counts distinct assigned clients rather than duplicate grid rows or noncanceled visits. The school panel explicitly shows **5 of 6 places used · 1 opening**. Canceled appointments remain on the actual schedule with the place reserved. No cancellation handler frees a standing school slot.

After the school connection is active, the roster editor becomes a day-place list: legacy planning-time inputs and the old planning-time weekly booking control are hidden. Actual times appear in **Booked school sessions**, read directly from canonical EHR appointments, including previously booked visits with an outstanding planning link. The school/provider/client affiliation boundaries remain checked. An unlinked visit is visible but must gain a verified planning link before the school-specific time-edit control is enabled.

School scheduling responses/display and printable classroom slips expose only the needed pickup information. Billing/service codes, diagnoses, private session pins and guardian details are omitted. The print template escapes all supplied text. Clinical signatures, claims, appointment conflicts and school closure rules remain in their existing workflows.

## Validation

```sh
SCHOOL_TRANSITION_TEST_MYSQL_PORT=33921 node frontend/node_modules/vitest/vitest.mjs run --config backend/vitest.school-transition.config.js
node frontend/node_modules/vitest/vitest.mjs run --config backend/vitest.clinical-scheduling-readiness.config.js
node frontend/node_modules/vitest/vitest.mjs run --config frontend/vitest.chart-school-cutover.config.js
node frontend/node_modules/vitest/vitest.mjs run --config frontend/vitest.auricwell-transition.config.js
```

- School/cutover/identity backend suite: **86 passed**, 11 files, including **14 native MySQL tests**. Native tests use a task-owned loopback database, never the application .env or production proxy.
- Clinical scheduling/agenda suite: **152 passed; 40 skipped** in separate opt-in database suites. Those skips do not include the 14 native school tests above.
- Parent portal/school UI suite: **238 passed**, 30 files.
- Existing EHR transition UI suite: **115 passed**, 13 files.
- Changed Vue SFC script/template compilation and `git diff --check` passed.

Native tests verify real slot claims, actual appointment time preservation, append-only actor attribution, weekday/cache synchronization, 5-of-6 capacity after cancellation, correct student labels, and absence of service codes in school responses. They also retain existing conflict, signed-note, closure, source-identity race and rollback checks. The first native attempt was blocked by sandbox loopback permissions; the authorized local retry exposed mixed-collation day joins, which were corrected and then passed against MySQL. No production check is implied by local test success.

## Release and acceptance

No new migrations or environment variables. Existing migrations **1786** (school transitions/links and safety trigger) and **1858** (reviewed cross-agency chart identity) must already be applied. Release backend/frontend together. No background job, recurring mail, mass account merge or automatic data repair runs on deployment.

Signed-in acceptance:

1. Open the already-linked child's staff chart. Verify branded ITSCO/NLU choices; switching preserves each agency's own records.
2. Open the parent's authorized family view. Verify one child/card/count with the two affiliation choices, and chart-specific permissions after switching. An unlinked namesake must stay separate.
3. Apply the reviewed November 30 batch in each applicable practice. Record saved/already-active/no-school/blocked pairs; resolve ambiguous names and report the final live counts. This is the outstanding live configuration action, not completed in this handoff.
4. Preview/import a school visit whose old slot time differs. Confirm the EHR time stays unchanged and the standing weekday is linked. A client with no occupied place should reserve an available same-day place. Full/different-day cases must ask for review instead of taking someone else's place.
5. In SchoolCareBridge, verify the actual session time, name and duration and the day-place count. Cancel one visit; the assigned place/count must stay reserved. A classroom slip must contain no billing code, diagnosis or private session pin.
6. Existing bookings are retained. Re-preview the same agenda to reconcile a planning link rather than deleting/recreating appointments. A failed partial import must retain its saved IDs for normal recovery.

Usual paired rollback is sufficient; there is no schema rollback. Preserve any legitimate post-release date/standing-placement changes and all audit history. The task-owned database and sparse worktree are removed after remote commit verification; shared dependencies and unrelated work remain untouched.
