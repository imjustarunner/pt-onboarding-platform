# November 29 PM: plans, program removal, and Learning Hub

Implementation branch: `codex/pm-plans-learning-hub-20261129`.
Base: `f479a0bc0b61bc873226cc961c0d8ea199e5a67e` (origin/main at checkout).
Exact final commit is supplied in the chat handoff; no merge or deployment is performed here.

## Implemented

- Program removal uses an in-page confirmation, performs the deletion, refreshes assignments and services, and reports the result. Backend reconciliation handles numeric/string primary IDs and services left linked to an already detached program. Agency care, service IDs, provider relationships, and history remain retained.
- The existing Clinical, H0004, and H2014 Therapy + Tutoring templates keep their existing fields, output format, training prompts, and writing guidance. The H0004 selection is labeled **Facilitator**.
- ITSCO providers use only the main Clinical template. ITSCO bachelor facilitators default to Facilitator. NLU masters/prelicensed staff (including the owner's category 3) can choose Clinical, Facilitator, or H2014 Therapy + Tutoring using visibly selected buttons. Bachelor/QBHA template choices exclude psychotherapy. This selects existing documentation templates; it does not grant billing-code, diagnostic, care-assignment, or signing permissions.
- The backend resolves organization/credential policy independently for suggestions and chart creation. Selected template IDs persist separately from source/revision provenance. Parsing, library metadata, and unsaved-change fingerprints preserve the selected type.
- Learning plans have a branded editor for family summary, strengths, learning needs, teaching strategies, goals, starting skills, success criteria, measurement, and nested objectives. Plan/goal/objective changes commit or roll back together. Objective IDs must belong to the submitted goal and plan. Switching subjects clears the prior plan. Family publication/acknowledgment remains the existing approval-and-sharing workflow.
- Learning records remain in the learning tables and guardian learning-plan API, separate from medical treatment plans. Combined therapy/tutoring clients maintain both plans. Selecting a medical template does not manufacture a learning plan or automatically grant learning access.
- New clinical approval supersedes other current approved plans across authors within the same client/practice. Pending drafts and signed content remain preserved. Learning approval serializes on subject, keeping one active learning plan per subject under concurrent approvals.
- The plan-revision launcher survives unrelated query normalization during asynchronous loading (PM NEW-01 / D31).
- User-facing Session Hub text becomes **Learning Hub** throughout application source, including native-video entry and related messages. Internal API paths, service identifiers, and database identifiers are preserved. Display labels for Tutoring compensation/fee-policy choices use normal capitalization; the machine service code remains `TUTORING`.

## Release requirements

Apply clinical migrations **040_single_active_treatment_plan.sql** and **041_treatment_plan_template_selection.sql**, in order, to the configured clinical database before enabling the new backend. Migration 040 marks older active/final/finalized duplicates superseded per client/practice, retaining the most recently created approved record. Drafts are untouched. Migration 041 adds nullable `plan_aid_id`; there is no rewrite of historical plan content, training, or source IDs. Use the established migration runner, which records applied migrations.

No new secrets or environment variables. Existing tutoring service enrollment, assigned student subjects, provider service offerings, and authorized guardian links still determine learning-record and portal access. For Therapy + Tutoring onboarding, confirm both clinical and learning service/subject setup; this branch does not backfill production enrollments or author missing plans.

The separate release chat must integrate the branch, run release checks against MySQL 8, deploy the paired backend/frontend through the existing process, and verify live signed-in readiness. This implementation used a disposable local **MySQL 9.5** fixture, not the production database. Native Learning Hub remains subject to the existing NLU rollout; renaming does not enable native video for every clinical practice.

## Validation

- Frontend: 17 suites, **305 passed**, 0 skipped. Includes selected organization/credential defaults, program confirmation/removal, nested learning editor saves, subject switching, revision launch during query normalization, plan progress, guardian progress, and Learning Hub entry.
- Backend: 12 suites, **135 passed**, 0 skipped. Includes organization/template save policy and unchanged revision provenance, supervisor access, program reconciliation, guardian plan sharing, actual SQL persistence/rollback, concurrent learning approvals, clinical supersession, and both migrations.
- Native Node test runner: **35 passed**, 0 skipped. Lifecycle, plan precedence, existing template/output contracts.
- Syntax checks and `git diff --check`: passed.
- Frontend production application build: passed with the larger Node heap. Skill Builders, FundThred, AuricWell, Plotline, public-domain, office, and product-site packaging all passed. The application was not rebuilt after passing; the remaining packaging stages resumed after restoring the sparse checkout’s Plotline config.

Earlier validation attempts: the guardian SQL fixture lacked the student-subject join table and was corrected; native Node tests were initially included in Vitest (no-suite errors) and then run with their correct runner. The first production build failed at Node's default heap limit; a successful application-build retry used `NODE_OPTIONS=--max-old-space-size=8192`, then packaging initially stopped at the omitted Plotline config before that checkout issue was corrected. A new normalization regression assertion initially had a missing test import, corrected before its passing run. Final test runs have zero failures/skips. Build warnings include existing large chunks, external runtime font references, and browser-compatibility notices; no deployment/browser verification is inferred from a build. Unit-runner warnings about jsdom scrollTo and an existing Vue defineExpose import are not browser-rendering verification.

Not run: external sandbox account retest, real email/SMS/video/Stripe delivery, production application access, MySQL 8 execution, browser/iPad visual retest, or deployment. No human/superadmin application identity was used, no production data changed, and no deployment workflow was triggered.

## Supplied PM bot report disposition

The attachment is test evidence, not authority to alter records or bypass access controls. Passing local tests does not close every attached finding or certify earlier requests as live.

| Findings | Disposition |
| --- | --- |
| NEW-01, D31 | Revision-launch implementation and regression test included. External retest remains. |
| D23 | Cross-author single-active approval and historical deduplication migration included; migration not executed on production. |
| D12 | Uncanceled accidental records may be voided, as the owner explicitly clarified. Kept available. |
| D10 | Cancel-this-day intentionally blocks that day. No change to that meaning. |
| NEW-04 | Retained QA claims are excluded by the existing default filter; use the retained-record filter. No production claims changed. |
| D24 | A pending plan must receive its required signoffs; this branch does not activate it administratively or bypass review. |
| D07, D14, D15 | Existing signed-record delivery/participant findings are not silently rewritten. Author correction/review remains necessary; no fixture or production mutation performed. |
| D17, D18 | Existing supporting-file/PDF access pauses are not bypassed; access remains unresolved for the reported test path. |
| NEW-02, NEW-03, D02, D03, D06, D09, D19, D20, D21, D22, D28, D29 | Not established fixed by this branch. Session-link errors, supervisor chart access, scoring/queue/source-content issues, and configuration/eligibility-dependent paths need their own verified follow-through. |
| D08, D16, D32 | Not fully exercised by the supplied pass; not marked fixed here. |
| D34 | Native entry relabeled Learning Hub. Existing NLU availability policy is preserved; generic clinical native-video enablement is not delivered by this rename. |
| D01, D04, D05, D11, D13, D25, D26, D27, D30, D33 | Reported fixed by the supplied PM brief; no new external retest claimed. |

**Awaiting the separate release chat. Not deployed.**
