# Melissa Mendez — NLU transition roster and dual services

Branch: `codex/nlu-transition-provider-roster-20261130`. Base: `ecd70fcd2` (the prior transition booking access release). Independent of the bulk scheduler handoff except that both should be retained when integrating. This implementation chat does not merge main or deploy.

The owner explicitly requested Melissa Mendez appear in the Next Level Up transition workspace, then clarified that she provides **Learning and Clinical** at NLU. Existing migration 1231 assigns her the NLU `tutor` membership; global-role filtering can omit her from EHR selection. The transition board also excludes providers with no activity in the last three payroll periods.

Changes:

- The EHR workbench requests agency-qualified providers/tutors. Its provider selector respects an active membership's care role even when the global role is staff. General clinical-assignment lists remain unchanged. Inactive memberships stay excluded.
- NLU's transition roster explicitly includes the uniquely identified, active Melissa Mendez provider even without recent payroll activity. Actual payroll ranks and totals stay intact; a no-activity addition follows ranked providers and has an explanation. Other zero-activity accounts remain excluded. ITSCO ordering and Group 8 are unchanged. No synthetic accounts or role-ineligible staff are added. Duplicate active Melissa provider identities stop the roster for review rather than choosing one arbitrarily.
- EHR import authorization recognizes an agency-qualified tutor's actually offered learning service; clinical authorization is not implied by a tutoring role.
- **Migration 1902_melissa_nlu_clinical_and_learning.sql** corrects only the uniquely identified active Melissa membership in NLU agency 6 (matching the known NLU slug). Her NLU care role becomes non-administrative `provider`; explicit NLU offerings become `counseling` and `tutoring`, and NLU Sees clients becomes true. This does not change her global role, qualifications, compensation, other memberships, accepting-new-clients choice or public online scheduling enrollments. Clinical qualification and service-code checks remain in force. The original NLU role, offerings and Sees clients are recorded in a scoped migration annotation with `actorType=schema_migration`; no agent work is attributed to a human. The correction marker makes reruns safe without undoing later edits. Missing/inactive/ambiguous identities and a mismatched agency do not receive the update.

Validation: 73 backend tests and 23 interface tests passed. Includes seven real MySQL migration tests for both services, preserved other-agency/global settings, qualification checks, attribution, idempotency, inactive/duplicate/missing memberships and wrong-agency denial. Syntax and `git diff --check` passed. No dependencies were installed or builds duplicated.

Commands from repository root (native test requires a disposable local MySQL server, never a production proxy):

```sh
MELISSA_NLU_TEST_MYSQL_PORT=3349 frontend/node_modules/.bin/vitest run --config backend/vitest.nlu-transition-roster.config.js
frontend/node_modules/.bin/vitest run --config frontend/vitest.nlu-transition-roster.config.js
```

Release: integrate this feature with the existing release queue, record exact source/release SHAs, apply migration 1902 through the established process, and release the paired backend/frontend to `ptonboard-dev/us-west3` (`onboarding-backend`, `onboarding-frontend`). Migration 1901 belongs to the separate bulk scheduler handoff; keep both migration files.

Live acceptance through normal signed-in use or authorized scoped automation:

1. Confirm exactly one active, non-demo Melissa Mendez membership belongs to NLU agency 6. If not, report the concrete mismatch; do not create another account or make a different Melissa a provider.
2. Verify migration 1902's correction annotation and per-agency service settings. Use the current actual release/Cloud/DB identity; do not authenticate/audit as Michael or Melissa. Confirm actual existing qualifications support Clinical. If they are missing, retain the requested service configuration and have the owner complete the existing qualification settings; never invent a credential.
3. Refresh the transition workspace, switch to NLU and verify Melissa appears once with her individual checklist/client tools. In EHR Transition, verify she is selectable by name and has the correct assigned clients; no foreign clients should become visible.
4. Verify Clinical and Learning on her NLU services and verify ITSCO roles, unrelated providers, public enrollment choices and existing payroll groups did not change.

No live data was read or changed and nothing was deployed or sent by this implementation chat. If rollback is needed, use the recorded before-image for an explicitly attributed scoped correction; preserve the original annotation and unrelated profile fields.
