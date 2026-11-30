# Staff scheduling before provider activation

Urgent implementation handoff for the designated release chat. The owner reports that providers are ready for scheduling, except for the six one-week holds below. The screenshot shows Rachel Finch (#507) blocked in EHR Transition → Import schedule by the provider activation message.

## Source and release requirements

- Branch: `codex/transition-staff-scheduling-20261129`.
- Base: `2f6eae2c91f8944c41c60379162c990406f2d8e7` from `origin/main`.
- Production target for the coordinator: `ptonboard-dev`, `us-west3`, `onboarding-backend` and `onboarding-frontend`, through the established paired release process.
- This branch changes backend code and tests only. No frontend build or new migration is required by this change. Existing school transition migration 1786 and its safety trigger remain required for school-slot linkage.
- No production access, rollout flags, account conversions, Google access, client records, appointments, or messages were changed in this implementation chat. Live readiness and successful bookings still need verification after deployment.

## What changes

Active ITSCO administrators and support staff with active practice membership may prepare an eligible provider's appointments before the provider's personal transition completes. This includes staff preparing their own caseload. Care eligibility, active client-facing assignments, agency boundaries, service eligibility, conflict review, and ordinary appointment validation still apply.

The existing administrative agenda-import workflow already supplies the signed-in staff member to the booking gate. School transition setup, agenda preview and commit, weekly school booking, and final school-slot linkage now retain that staff identity through their own booking checks. Previously those later checks could reject an import that the staff member was authorized to start.

Staff preparation does not change provider rollout entries or account conversion state. Ordinary provider accounts whose transition is pending still cannot self-schedule. Runtime writes retain the actual signed-in staff actor; request-body IDs do not establish staff authority.

## Requested one-week holds

The owner explicitly listed **Gini, Nicole, Aneta, Chase, Liz, and Tracy**. Defer their personal transition/activation for one week; staff must still be able to import their clients and prepare appointments. These names record the owner's requested exceptions, not a verified live-state report. Resolve them against the existing provider roster before any scoped activation operation; do not infer identities from first names alone.

Other providers can proceed through the normal readiness and individual activation process. This branch does not perform a blanket activation or bypass password/recovery/mail verification. Existing chart-import functionality remains available independently of provider account activation.

## Validation

- Scheduling suite: **1,764 passed**, 110 skipped. The local Node 22.12 worker runtime initially could not import `node:sqlite` in the unrelated biography suite. That suite's 25 tests passed with `NODE_OPTIONS=--experimental-sqlite`; the other 1,739 scheduling tests passed in the broad run.
- School transition suite: **61 passed**, 12 skipped.
- Clinical scheduling readiness suite, including agenda import: **98 passed**, 37 skipped.
- Optional MySQL scenarios were skipped because no disposable test database was configured. No production database was used.
- `git diff --check` passed. No frontend source changed.

Regression coverage includes staff importing their own or another provider's pending caseload, unchanged provider activation, inactive/unaffiliated staff denial, ordinary provider denial, continued care eligibility enforcement, school handoff dates, preview/commit rechecks, weekly booking, and school-slot linkage with the actual staff actor. These suite totals overlap and are not an aggregate unique-test count.

Commands run from `backend` using the existing shared dependencies:

```sh
node ../frontend/node_modules/vitest/vitest.mjs run --config vitest.scheduling.config.js
NODE_OPTIONS=--experimental-sqlite node ../frontend/node_modules/vitest/vitest.mjs run --config vitest.scheduling.config.js src/controllers/__tests__/scheduling.providerBiographySelfEdit.test.js
node --experimental-sqlite ../frontend/node_modules/vitest/vitest.mjs run --config vitest.school-transition.config.js
node --experimental-sqlite ../frontend/node_modules/vitest/vitest.mjs run --config vitest.clinical-scheduling-readiness.config.js
```

## Coordinator acceptance checklist

- [ ] Integrate this source commit and release through the existing process; record the exact source and deployed commits in the release receipt.
- [ ] With a normally signed-in authorized staff account, open **EHR Transition → Rachel Finch (#507) → Import schedule**. Verify schedule options load without the provider activation error.
- [ ] Preview the reviewed source schedule and confirm client, provider, school/office location, dates, and recurrence. Save through the ordinary import workflow and verify the resulting appointments. Exact source times and clients must come from the reviewed schedule, not assumptions.
- [ ] Verify school weekly booking and school-slot linkage also work for an eligible provider whose personal account transition is pending. Existing slot identity and school effective-date checks must still pass.
- [ ] Verify a held ordinary provider's personal scheduling remains disabled and that staff can nevertheless prepare that provider's clients and appointments.
- [ ] Confirm the six requested holds against the authorized roster before proceeding with any separate provider activation work. Use the established scoped application operation and accurate audit attribution.
- [ ] Report actual booking/readiness counts and remaining blockers. Releasing this code alone does not establish that appointments have been imported or other providers have been activated.
