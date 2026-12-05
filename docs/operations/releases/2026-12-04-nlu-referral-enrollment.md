# NLU enrollment, contact referrals and merge choices

Implementation handoff for December 4, 2026. **Awaiting the separate release chat. Not deployed.**

Feature branch `codex/nlu-referral-enrollment-20261204`, based on `7c4f39652c6dd73bbc536555147d49431ced4e7a`. The implementation receipt provides the pushed commit SHA.

## Review and merge

School merge comparisons allow staff to choose each usable value independently of the chart ID they keep. The preview and transaction agree on the recorded DOB, name, year, status and identifier. School care defaults remain the starting selections, and an explicit status choice carries the matching lifecycle status ID. Where a choice would clear the legal identity or close an active chart, the comparison explains why it is unavailable. Protected records and conflicting identities still use the existing guards.

## Referral and chart linking

- The referral entry puts the agency's Client Exchange first and lists other eligible Mental Range member practices. The existing Exchange handles referrals within the originating agency. A referral to a second practice asks an authorized linked client or guardian to review the requested service and reason in their signed-in portal.
- Acceptance records the exact permission and its actor and time. The receiving practice gets the authorized contact fields and requested service. The family's reason stays in their private receipt. A new prospective chart is created when needed. Receiving staff can issue the published counseling, tutoring-only, Therapy + Tutoring or academic evaluation packet to that same chart and account.
- A referral creates an identity link across agencies and maintains separate chart access. Future verified family portal enrollments also link an unambiguous legal-name and DOB match on the same authorized account. Shared family email alone does not link children, and support staff with access to both charts can use the existing reviewed link action for unresolved matches.
- Revocation is recorded in the family portal, removes the contact details from the receiving referral card, closes the referral's enrollment link and alerts the receiving team. Original signed records and audit events are retained. This permission is for referral contact. The destination's service enrollment and signed consents follow its own packet.

## Enrollment

- NLU's public Enroll page and old TPlusT route open the dedicated Therapy + Tutoring packet. It uses the agency's clinical interview, safety, billing and agreement steps together with learning questions and a separate tutoring agreement. Tutoring-only retains its education packet. Academic evaluation adds a testing goals and history section to the published evaluation path.
- Learning enrollment includes grade, school, subjects/challenges and optional document uploads. Tutoring and combined enrollment require a contact phone number and a typed tutoring agreement signature. Counseling keeps the required reason for care when families skip optional questions, shows the current agreement state and displays progress during saves and final submission. The sex choices and optional description remain available, with a label for the plus control.
- Completion separates enrollment receipt from on-demand password setup and points NLU portal access to the agency app. Local prefetching starts CAPTCHA script loading earlier, and background package and branding loading avoid interrupting the form. Real delivery and production timing require release validation.

## Release readiness

1. Apply `1934_nlu_bridge_enrollment.sql` for the separate English and Spanish NLU bridge links. Each edition is active only when its language already has an active published office master. The December5 production preflight found English published and Spanish absent, so the Spanish bridge remains inactive. Apply `1932_collective_contact_referrals.sql` for referral decisions and event history. Concurrent People Operations and calendar migrations use 1931 and 1933.
2. Release backend and frontend together. Existing KMS and tenant forms senders are used. Verify the offering practices are current Mental Range members, NLU's counseling and tutoring masters are published with the expected materials, and the NLU forms mailboxes can send. Enable and publish an evaluation service before advertising the testing workflow.
3. Check the integrated public Enroll links, completed agreements and return links with synthetic fixtures. Verify from authorized family/support accounts that an accepted referral lands in the approved agency and that revoking it closes the contact permission and dedicated packet. The release coordinator owns these checks and deployment.

## Validation

- **115 backend tests passed** with synthetic MySQL 9.5 fixtures, including two-schema school reconciliation, explicit field choices, conservative account linking, idempotent referrals, destination isolation, packet binding and revocation. Both migrations applied twice to a disposable schema.
- **138 frontend tests passed** and cover the merge controls, regular Client Exchange, NLU public entry, permission receipts, tutoring and office enrollment, CAPTCHA lifecycle, and completion messages.
- **25 Node duplicate and merge utility tests passed.** No failures or skips in the final focused suites.
- Local Chrome confirmed the tutoring agreement terms and signature are visible and the checkbox fits at 390 px and 1280 px. The fixture blocked external requests. Earlier browser runs exposed an import issue, a viewport reload timeout and the shared desktop checkbox sizing. Those checks passed after corrections.
- The production Vite application build completed in 1m 29s with a 12 GiB Node heap. The disposable build used this revision’s public assets with `copyPublicDir:false`. Vite emitted its existing large-chunk warning.
- Earlier frontend regression runs caught a disabled radio attribute and stale fixture expectations. These were corrected before the final run.
- Full repository-wide suites, static-site packaging, live CAPTCHA and delivery, authenticated production enrollment and production performance measurements were outside this validation. All attachments were treated as QA evidence. No live QA records were changed, and no production account or credential was used.

Run from the repository root with installed dependencies:

```sh
EVIDENCE_MYSQL8=1 EVIDENCE_TEST_SOCKET=<local-fixture-socket> node frontend/node_modules/vitest/vitest.mjs run --config backend/vitest.nlu-referral-enrollment.config.js
node frontend/node_modules/vitest/vitest.mjs run --config frontend/vitest.nlu-referral-enrollment.config.js
node --test backend/src/utils/__tests__/clientNameDuplicate.test.js backend/src/utils/__tests__/identityHygiene.test.js
```
