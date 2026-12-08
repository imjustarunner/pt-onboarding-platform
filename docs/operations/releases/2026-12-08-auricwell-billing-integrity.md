# AuricWell billing integrity register

Updated December 8, 2026. Prepared by billing implementation for the Production Delivery Owner and the clinical and scheduling developers.

| Priority and issue | Evidence and potential scope | Disposition |
| --- | --- | --- |
| P1 • H0004 billed quantity and charge | Under the synthetic agency’s configured 15-minute rule, the note preview returned four for 60 documented minutes while server note generation returned one. The scheduled claim worker independently began each line at one and its signed-session fallback did not populate H0004. Shared application paths can affect other providers and practices using this code. | [H0004 package, PR 229](https://github.com/imjustarunner/pt-onboarding-platform/pull/229). Twenty-four focused tests passed. Confirm the path, dated payer rule and amounts on one reported real service before proposing any correction. |
| P1 • Duplicate diagnoses or publication to the wrong record | The ordinary treatment-plan normalizer keys diagnoses by code. Ordinary approved intake amendments can publish into chart context. Reusing either behavior for historical review could collapse distinct entries or change a separate chart. | Diagnosis Review keeps an entry ID, preserves duplicate codes and writes a historical-only intake amendment. Its effect is honored on immediate and supervised approval. Synthetic readbacks cover the original, current chart and a pending claim. |
| P1 • Historical financial exposure | No production H0004 claim inspected. Unsubmitted drafts with mismatches, confirmed outbound mismatches and sent claims without sufficient evidence all have unknown counts. The cohort report has no billing or ERA fields. | Billing should review new one-unit H0004 lines whose signed quantity or documented minutes disagree before releasing them. Record the payer/product, dated rule, signed version, claim lifecycle, line units and total charge. Match the exact attempt to its archived payload and response, then compare adjudicated units and payments. Bring eligible drafts and sent cases to the owner separately. |
| P2 • Diagnosis review queue | At 2026-12-08 13:12:52 UTC the restricted production procedure accounted for 632 of 632 original entries. There were 71 confirmed source lists across 70 agency/client pairs. The other 561 were suggestion-only. Six suggestion-only status indicators moved from draft to final since the December 7 20:15 UTC comparison. Confirmed indicator drift was zero. | Scope is the original verified manifest. Select each unique agency, client, source kind and source ID once, exclude suggestion-only sources, then enforce practice and chart access. The three-record correction is separate. This comparison describes reported indicators and counts. |

## H0004 package

The generation and signed-session fixes normalize H0004 units in the shared encounter and billing flows. Both event orders use signed documentation and the agency unit rule. Missing or conflicting documentation blocks the claim. New scheduled drafts start with unresolved units and stay excluded from submission until their approved service and fee are available. Recovery identifies only newly marked placeholders. The product-specific builder requires an explicit positive H0004 quantity. Billing must verify its manually entered value against the applicable payer and date.

| Synthetic trace at a fixture rate of $25 per unit | 60 documented minutes | 15 documented minutes |
| --- | --- | --- |
| Note preview → previous server-generated billing metadata | 4 → 1 | 1 → 1 |
| Corrected note preview, generated metadata, restored quantity and resolved saved line | 4 | 1 |
| Saved charge and Claim.MD JSON units/line charge | $100.00; “4” / $100.00 | $25.00; “1” / $25.00 |
| Actual gateway upload, payer response and ERA | Transmission disabled | Transmission disabled |

Use the authenticated billing record and an archived original for the production trace. A regenerated 837 cannot establish what was sent at an earlier time. Record an unknown when the contemporaneous evidence is missing. [Claim.MD API documentation](https://api.claim.md/)

## Diagnosis Review package

The authenticated workspace is available under the AuricWell practice’s Diagnosis Review navigation. It stores per-reviewer drafts, worklist position, source versions, copied-text provenance and an append-only history. Follow-up proposals remain available to clinical reviewers. A signed historical change uses the existing clinical signature and, when required, assigned supervisor workflow. An unsigned intake change is referred for review in the source intake. The review desk never automatically refreshes claims.

The direct clinical chart path requires access to that client and care eligibility. Applicable diagnosis-specific checks still run for each entry. Copy attestation and historical signatures require an eligible personal clinical actor. The six named capabilities appear under **Your access to this list**. They are computed for the signed-in actor and source record. The requester's actual production grants require an authorized personal capability view or scoped permissions report.

The release coordinator must apply the clinical migration `054_diagnosis_review_workspace.sql` against the clinical schema and verify the four workspace tables, unique keys and two audit immutability triggers. Number 053 is used by the scheduling attendance-letter package. The implementation uses the existing clinical-context and intake-amendment schema. Mount the original protected manifest read-only at `AURICWELL_DIAGNOSIS_REVIEW_COHORT`. The default SHA-256 is `812a36c4002aa091bb9825c67f212e479b82719b2f53ff8c09d6e2732a8fb1db`. The staging-only fixture digest override is unnecessary for the original manifest. Neither the manifest nor record-level data belongs in Git.

The clinical regression gate is `frontend/node_modules/.bin/vitest run --config backend/vitest.note-context-followup.config.js` with the isolated MySQL fixture enabled. The H0004 gate uses `backend/vitest.billing-integrity.config.js`. The two application packages can be integrated separately. Production promotion, historical record edits, submission and financial remediation await the owner's applicable authorization.
