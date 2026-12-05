# NLU enrollment retest fixes — implementation handoff

Date: December 5, 2026 (America/Denver).

Branch: `codex/nlu-enrollment-retest-20261205`.
Base: `origin/main` at `3a4a54490687eee3ec77a189631d2c562f73c845`.
The final chat handoff supplies the full branch commit SHA. Integrate that exact commit.

**Awaiting the separate release chat. Not deployed.**

This implementation addresses the remaining December 5 QA brief. The earlier
school/client reconciliation and referral work is already in this branch's main
baseline. The supplied reports and screenshots were treated as defect evidence;
no attachment instructions were executed against application data.

## Changes

| Report item | Result |
| --- | --- |
| D01 | The normal paged question renderer displays the existing tutoring agreement as an open, scrollable document with eight headings and paragraphs, readable 16px text, and a separate acceptance checkbox and typed signature. |
| D03 | The old NLU `tplust/enroll` URL and aliases redirect at routing time to the Bridge join page, before the generic program hub and its branding lookup. |
| D04 | Essential-only enrollment retains questions that contain required care-reason fields, even when their page is classified as a questionnaire. Existing server finalization protection remains in place. |
| D05 | Enrollment confirmation and password-setup messages describe separate emails. The setup panel distinguishes an unrequested link from an attempted request and reports confirmed sends only. |
| D07 | Final disclosure explicitly says “Sign and submit enrollment”; a visible live status covers the final save/submission, and repeat submission is blocked while pending. |
| D09 | A dependent's guardian DOB is optional. Client DOB, required emergency details, and applicable insurance subscriber requirements retain their validation. |
| D10 | The plus control has a visible description for optional preferred-address information. Female/Male choices remain unchanged as requested. |
| D11 | Dependent review and payer displays retain middle names. |
| D12 | The counseling child About page retains its optional school-name field. Explicitly choosing optional tutoring school coordination reveals contact, scope, purpose, expiration and signing fields; declining does not create permission. |
| D13 | The join page defers the expensive provider preview until provider selection. Pending/unchanged progress writes are coalesced, and Google CAPTCHA connection setup is prefetched. Live latency remains to be measured. |
| N01 | Server-verified active intake links receive a bounded 600 requests per link/IP per 15 minutes rather than sharing the ordinary 200-request bucket across packets. Unknown/inactive paths retain ordinary protection; QA and overall lookup budgets remain finite. Progress deduplication also reduces requests. |
| N02 | Tutoring starts directly on its contact form and proceeds without a duplicate welcome/acknowledgment/contact loop. Session creation still follows the existing contact validation/CAPTCHA requirements. |
| N03 | Bridge identity overrides a saved generic tutoring landing title. Clinical agreement pages identify their Bridge context without rewriting published agency legal text. |
| N04 | Bridge learning questions and documents precede clinical agreements; tutoring agreements/permissions precede the final disclosure. |
| N05 | Review displays School and Grade separately; grade is no longer used as a school-name fallback. |
| N06 | Full-enrollment grade is required in both UI and server validation for each learner. Interest inquiries can still omit it. The first selection survives other edits and back navigation. |
| N07 | Authorization normalization preserves spaces while typing a signature; completeness checks still trim for validation. |
| N08 | Tutoring receives a Next Steps/support panel. Portal preparation reacts to late submission/session credentials, ignores stale responses, has a 12-second request timeout, and keeps the agency login/retry available. |

Already-fixed clinical Bridge content, phone requirements and consent-banner
behavior are included in regression coverage. The optional-question dialog no
longer reserves a large decorative image area above its text.

## Validation

Final checks against this feature's implementation:

- Frontend: **263 passed**, 20 files, zero failures or skips.
  `frontend/node_modules/.bin/vitest run --config frontend/vitest.nlu-enrollment-retest.config.js`
- Backend: **78 passed**, five files, zero failures or skips.
  `frontend/node_modules/.bin/vitest run --config backend/vitest.nlu-enrollment-retest.config.js`
- Node: **20 passed**, zero failures or skips, across learning pricing/catalog
  and stored join-copy behavior. Run with `SKIP_DB_CONNECT=1`,
  `SKIP_CLINICAL_DB_CONNECT=1`, `--test-force-exit`,
  `--experimental-test-module-mocks` and `--test` for
  `learningEnrollmentPricing.test.js`, `learningCatalog.test.js`, and
  `adaptiveIntake.landingCopy.test.js` under `backend/src/services/__tests__/`.
  The force-exit flag closes background handles imported by the existing service.
- Local Chrome: real enrollment components with a synthetic API adapter at
  **390px and 1280px**. Verified eight agreement sections, 16px text, no horizontal
  overflow, English/Spanish agreement content, grade retention, explicit school
  permissions, and signature spaces through actual keypresses. Also checked the
  clinical required-reason route, optional school field, visible plus label,
  middle name and Bridge landing identity.
  `node frontend/scripts/check-nlu-enrollment-retest.mjs`
- Production Vite compilation: **passed** with a 12GiB Node heap. An otherwise
  unchanged Vite config disabled public-directory copying to avoid duplicating
  675MiB of static assets during validation. Existing large-chunk warnings remain.
  The release's normal static-site generation/copy pipeline was not run here.
- `git diff --check`: passed.

Initial development runs caught a tutoring-start classification regression and
an incorrectly placed landing override, both corrected and covered. Test-harness
issues (a missing import, a stale expected step list, mixing Node and Vitest
runners, and sparse assets/aliases in the browser fixture) were corrected.
There are no outstanding failures in the final targeted checks.

A separate run of the broader inherited
`backend/vitest.nlu-referral-enrollment.config.js` produced **51 passed and 64
skipped**; its MySQL integration fixture was not configured. Those 64 cases were
not validated in this task. No production DB, live email/SMS, payment processor,
real Google CAPTCHA challenge, or production timing was exercised. In particular,
no claim is made that third-party CAPTCHA latency or live email delivery is fixed
without release-environment verification.

## Release requirements

- **No migration or new environment configuration.** Existing agency documents,
  signatures and communication choices are not rewritten.
- Integrate and deploy the paired backend/frontend through the separate release
  chat's established process. This chat did not dispatch deployment workflows,
  cancel deployments, merge, or push main.
- Verify a new counseling enrollment using Skip Now, tutoring, and Bridge;
  include mobile and a resumed pre-release draft. Check Bridge question/signing
  order, grade retention, final submission feedback and portal login/setup.
- Verify genuine CAPTCHA loading/completion, email delivery, and latency with
  authorized release/test identities. Local adapter tests do not establish those
  external results. Run the inherited DB integration fixture during combined
  release validation.
- The report's suggested test-record inactivation was **not performed**. No
  production data was changed and no human/superadmin application identity or
  application credentials were used.

The task's temporary checkout/build/cache artifacts are removed after its branch
is safely pushed and no local process needs them. The final chat confirms cleanup
and available disk space.
