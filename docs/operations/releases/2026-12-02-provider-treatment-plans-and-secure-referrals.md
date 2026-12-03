# Provider treatment plans and AuricWell secure referrals

Implementation handoff: December 2, 2026. **Awaiting the separate release chat. Not deployed.**

Feature branch: `codex/provider-plans-secure-referrals-20261202`

Base: `origin/main` at `c463a63d61a61cd746671699fd8a0bd7dc82b07c`. The implementation receipt supplies the full pushed tip SHA. The original main checkout, its current commit and unrelated work were preserved.

## Treatment plans

Approving a provider's plan supersedes only that author's prior approved plans in the same agency/client. It no longer retires another provider's active plan. Both providers retain the existing shared chart access to active and historical plans; no medical-record access is granted by the new plan assignment.

The Treatment plans tab has **Plans used in provider notes**. An assigned provider can choose their own documentation default; an authorized clinical administrator can manage other assigned providers. Choices are active approved plans on the same chart. Automatic selection uses the provider's own authored plans. An imported or other-author plan requires an explicit reviewed assignment; the system does not guess that another provider's plan should apply.

Defaults have dated assignment history using the practice's timezone. Selecting a default affects new documentation from that date. Approved revisions advance defaults that referenced the author's replaced plan and retain the previous assignment period. Existing signed notes, approval content and signatures remain intact. Eligibility still checks the encounter date, plan approval, expiry and goals. Generation, Narriva source review, Plan-section generation, mobile preparation and note signing pass the actual provider identity. The chart response retains the complete plan list and adds the provider's `documentationPlans` for automatic note population.

Historical plans previously superseded by the global rule are **not automatically reactivated**. The clinician must review/revise and approve a current plan, or select an appropriate active approved plan. Client/provider assignments, appointment providers and existing guardian permissions are not changed by selecting a plan default.

## Public referral entry points

| Receiving practice | AuricWell page | Displayed referral fax |
| --- | --- | --- |
| ITSCO | `https://auricwell.com/itscoreferrals` | 719-431-8895 |
| Next Level Up | `https://auricwell.com/nlureferrals` | 719-750-0350 |
| Inner Strength | `https://auricwell.com/innerstrengthreferrals` | 719-302-2551 |

`/tisireferrals` is an Inner Strength alias. The three managed agency websites redirect `/referrals`, `/referral` and `/make-a-referral`, including trailing slashes, to their AuricWell page. Referral links in the websites also use these destinations. Redirects omit incoming queries. The central pages can be linked from any external website; an external site's owner can point its `/referrals` redirect at the corresponding AuricWell URL without using the managed website feature.

The form shows the practice identity and AuricWell as the facilitator, with the supplied fax alternative. No fax provider settings, inbound fax routing or production telephone configuration were changed. Coordinator update, December 2: production routes NLU to **719-750-0350**. The owner confirmed that number after reviewing the original handoff’s 919 area-code mismatch. The page, tests and browser check now use 719; inbound routing is unchanged.

## Referral lifecycle and referrers

- **Without an existing ROI:** collect only the referring professional/organization, client/contact name, contact email and requested service. Clinical history, files and DOB are rejected at this initial stage. The minimal request is staged encrypted and a generic AuricWell invitation goes to the client/guardian. No client chart or intake ticket is created yet.
- The invitation uses a random 256-bit capability in the URL fragment. The database stores its hash plus an encrypted delivery copy; the browser removes the fragment from history and sends the capability in private POST bodies. The link expires after 14 days and is consumed on signing or decline. Review is bound to the exact permission version/content. Signing records typed name, self/guardian authority, electronic-signature agreement, DOB, optional brief request, timestamps, content hashes and hashed request evidence in the encrypted payload. Decline does not create intake work. Expired permission cannot be filed.
- **With an existing ROI:** the referrer uploads a PDF up to 5 MB, with an optional limited service request. It is encrypted immediately and waits for private file checking and staff review. Passing a malware check does not approve the ROI's scope, validity or signing authority. Staff must verify those before filing.
- ROI checks use the existing private ClamAV scanner, locally when available or through `PRIVATE_PACKET_SCAN_JOB`. The job receives only a referral ID and lease marker. Original bytes stay within the existing approved private processing/storage path. Downloads are blocked until a completed clean result. Scanner events identify `private_scanner` with no human audit actor; the initiating staff event is separate.
- Email contains no patient/referrer names, clinical details or attachments. Private email bodies/capabilities use the existing encrypted communication envelope and omit tracking pixels. The response distinguishes accepted transport, queued, failed and uncertain delivery. Uncertain/sent/queued deliveries are not automatically resent. Held approvals use the original encrypted link and verify the pending request, recipient, template, agency Forms sender and current capability before transport; accepted sends update the referral receipt. Paused, opted-out and alias-blocked attempts also keep the capability encrypted in communication logs. Idempotent public retries confirm only submission/delivery and do not reveal the client's decision or care status to the referrer.
- Signed permissions and ROI uploads enter a private intake queue at `/admin/secure-referrals/<agencySlug>`. Tickets link to the private review. Existing stored intake access and the caller's agency scope are checked on all staff reads/actions. Sensitive request bodies are excluded from request logging; parser and service failures return safe messages.
- Staff verify legal identity, DOB, signing authority and whether the contact is the client or guardian, then choose an existing chart or explicitly confirm a new prospective client. Matching names/DOBs, surname-first variants and initials-only charts with the same DOB block duplicate creation. Existing chart care is preserved. New charts start `PENDING_REVIEW`; counseling/evaluation use clinical type, learning/tutoring use learning type, and coaching/consulting/undecided referrals stay nonclinical for triage. Guardian contact information is stored in the encrypted intake profile without creating portal access.
- Staff select an approved existing referring entity from the searchable directory. Administrators can approve a new **private** directory entry from the referral's professional details. These entries stay out of the public referral network. Filing adds the existing incoming `client_referral_links` relationship, so established referring-entity filters and dropdowns work for frequent referrers.
- Filing retains an encrypted referral/permission PDF and, where applicable, the checked original ROI in the client's Documents. It appends file/client/referral audit records. The original staged evidence remains retained. SQL changes roll back together; uncommitted private objects are removed, while ambiguous commit outcomes retain their evidence for receipt verification. Filing neither completes treatment consent nor gives the referrer medical-record access.

Legacy public-care receipts remain readable, and the other practices' existing entry flows remain available. This branch does not perform a mass import, repair live client records, send real invitations or grant any application identity to an agent.

## Validation

Node 22.12.0; installed dependencies reused. Database tests used an isolated local MySQL 9.5 socket with networking disabled and synthetic encryption keys/records. No production account or application session was used.

- Backend: **188 passed**, 17 files, zero failures/skips. Includes real SQL approval coexistence, pending migration 040, assignment-period advancement, rollback, referral encryption, retry identity, signature/decline/replay/expiry, referrer-status privacy, ROI quarantine and private worker attribution, prospective categories, surname/initial duplicate prevention, existing chart linking, encrypted guardian contact, private referrer creation, late SQL rollback, uncertain email delivery, private-link approval retries, and existing parent-email pause/opt-out/transport policies. External mail, KMS, scanner/Cloud dispatch and storage were replaced with synthetic test dependencies; AES-GCM encryption/decryption and SQL execution were exercised locally.
- Frontend: **116 passed**, nine files, zero failures/skips. Includes provider defaults and permissions, shared plan panel regressions, both public referral paths, signature/decline/error recovery, staff matching/file review, website links, privacy paths, analytics exclusion and encounter-plan utilities.
- Node utilities: **25 passed**, zero failures/skips, covering Narriva plan lifecycle/approval eligibility, plan precedence and public-directory restrictions. The initial run retained an open imported-service handle after assertions; it was stopped and rerun successfully with the repository's `--test-force-exit` option.
- Production application build: **passed**, all five Vite entries, 1m 20s with a 12 GiB Node heap. Public assets were read from a clean existing checkout at the same public-tree revision. Public copying was disabled in a temporary validation config to avoid another 673 MiB copy. Output was about 62 MiB. Existing large-chunk warnings remain.
- Both changed static routing generators passed. The artifact check passed **18 agency redirects and five AuricWell entry routes**, including correct destinations, unique agency locations, no query propagation, privacy/cache headers and existing HTML targets.
- A fresh local Chrome/Puppeteer profile loaded **four compiled public pages**, checked all three fax numbers, ROI-path toggling and signature-fragment removal, with **zero uncaught errors**. APIs were mocked and all external page requests blocked. No sign-in, real referral or email occurred. Installed Puppeteer emitted its legacy headless-mode warning.
- `git diff --check` and JavaScript syntax checks passed.

Earlier development runs caught a missing synthetic client column, a scanner dispatch syntax error, a parent-panel mock consumed by the new child request, and an ITSCO duplicate `/referrals` Nginx location. These were resolved before the passing results above. No unresolved test failure remains.

Commands from the repository root:

```sh
PROVIDER_REFERRAL_TEST_SOCKET=<isolated-test-socket> node frontend/node_modules/vitest/vitest.mjs run --config backend/vitest.provider-referrals.config.js
node frontend/node_modules/vitest/vitest.mjs run --config frontend/vitest.provider-referrals.config.js
SKIP_DB_CONNECT=1 SKIP_CLINICAL_DB_CONNECT=1 node --test --test-force-exit backend/src/services/__tests__/narrivaPlanLifecycle.test.js backend/src/services/__tests__/treatmentPlanPrecedence.test.js backend/src/services/__tests__/publicReferralNetwork.test.js
node frontend/scripts/build-public-domains.mjs
node frontend/scripts/build-product-domains.mjs
node scripts/validate-provider-referral-routes.mjs
node scripts/validate-provider-referrals-browser.mjs
```

Not run: repository-wide suites, complete `npm run build` packaging, `nginx -t` (local binary unavailable), authenticated clinical browser tests, actual KMS/private-scanner/container execution, real email delivery, production routing checks or live data verification. Unchanged public-asset generators were not run against the shared asset checkout. The release coordinator must run the established integrated packaging/container checks and verify normal signed-in clinical and intake use after release.

## Release requirements

1. Apply main migration **1913_secure_referral_consent.sql** and clinical migration **043_provider_treatment_plan_assignments.sql** before the new backend serves requests. Main migration 1913 adds encrypted referral/evidence tables and the directory's public-listing flag. Clinical 043 adds assignment history. Coordinate numbering if another handoff has claimed either number.
2. Clinical migration **040_single_active_treatment_plan.sql** is corrected to partition by author for installations where it has not run. The clinical runner tracks applied files by name and skips successful migrations. **Do not rerun a recorded 040 or automatically reactivate historical plans.** Existing globally superseded plans need clinician review as described above.
3. Release backend and frontend together using established packaging. Update the existing private scanner image built with `backend/Dockerfile.packet-scanner` to include the `referral_permission` handler. Reuse `PRIVATE_PACKET_SCAN_JOB`, its approved IAM execution identity, private ClamAV configuration, SQL access to the new tables, and the referral/document KMS key permissions. No new scanner service is required. Missing/incomplete scanning keeps ROI files blocked.
4. Reuse configured `REFERRAL_KMS_KEY`/`DOCUMENTS_KMS_KEY`, private GCS storage, demographics/guardian encryption and `CLIENT_CHAT_ENCRYPTION_KEY_BASE64` for private delivery envelopes. The existing practice Forms mailbox must be authorized to send through the normal communication policy. Verify actual delivery/approval receipts before declaring invitations live. No new secret value is introduced by this branch.
5. Enable/verify the receiving practice's published service catalog and reCAPTCHA configuration, including **auricwell.com** as an allowed hostname. Verify the same-origin `/api/public/secure-referrals/*` forwarding on AuricWell; the new pages use the established public API path. Agency redirects and the central HTML routes are generated by the two checked build scripts. No DNS, production fax, website redirect or cloud setting was changed in this implementation chat.
6. Complete the practice's normal review of permission language, legal representative authority, special-record handling, retention and configured processing agreements before real use. Staff review is enforced; a typed signature or uploaded PDF is not treated as independently verified authority. [HHS authorization guidance](https://www.hhs.gov/hipaa/for-professionals/privacy/laws-regulations/index.html) and [HHS guidance on electronic authorizations](https://www.hhs.gov/hipaa/for-professionals/faq/how-do-hipaa-authorizations-apply-to-electronic-health-information/index.html) informed the design. This is an implementation receipt, not a claim of live compliance certification.

Rollback must preserve signed plan/referral evidence and new assignment history. Prior backend code reintroduces global plan supersession; account for that behavior in any rollback decision. No main merge/push, deployment workflow, deployment cancellation or production-data operation was performed. Temporary checkout, build, local database and browser artifacts are removed after the pushed commit is verified when no process needs them.
