# Public care enrollment and referrals

The care websites now share branded `/enroll` and `/make-a-referral` entries.
The short `/referral` alias redirects to the latter. The covered websites are
ITSCO, Next Level Up, The Inner Strength Institute, Rise Revive, MH4Kidz and
Kimi Cain Life Coaching. Header links are added to their existing public pages.
Software, management and network-only websites are not represented as direct
care providers by this change.

## Enrollment

The page reuses the agency's existing adaptive enrollment service registry and
public program directory. Counseling, tutoring, coaching and consulting link to
existing Join flows. Other published service buckets (such as evaluation) offer
a limited service request through the referral entry until that service has a
supported enrollment route. Program enrollment/event portals remain available.
The catalog read does not create forms, intake links, provider or client records.
Existing non-care organization enrollment pages are retained.

The site's own active agency must resolve; there is no fallback to a shared
platform/support agency. Prelaunch or unconfigured organizations show contact
options rather than fictional services or working-form claims. No tenant setup,
clinical eligibility, enrollment consent or rollout policy is changed.

## Referral intake

The public form asks for referrer identity/relationship and a callback method,
the referred person's name, optional date-only DOB, service, an explicit contact
instruction and an optional brief request. Attachments, detailed clinical
records, payment details and Social Security numbers are outside this form.
Two unchecked attestations require authority/required permission and acknowledge
limited information, intake review and the absence of appointment/treatment
consent. Submitted wording, version and time are retained with the answers.
This is a submitter assertion, not verified identity, guardianship, a clinical
release or a signed treatment consent. It grants no chart or portal access.

Server-side validation binds requests to the website's agency, checks Origin,
CAPTCHA action/score, request size and bounded fields, and applies the existing
public support rate limiter. JSON is required. A random idempotency key supports
retries on the same page after an uncertain response; changed answers need a new
key. Reloading/closing the page discards answers and the local retry key.

The existing KMS/AES-256-GCM document encryption service encrypts the entire
referral payload with agency/website/record-bound associated data. There is no
plaintext fallback. A transaction saves it and a metadata-only support ticket.
The normal ticket queue offers an `Open private referral for intake review`
link. Public requests create no client, guardian, consent, appointment, email,
text or invitation. A receipt means saved for intake review, not inbox delivery.

Private review uses `authenticateRequired` (ordinary `authenticate` skips most
`/api/public/*` routes), followed by the existing agency intake staff membership
and role check. Each successful read appends an access record before returning
plaintext. No public receipt lookup or referral mutation endpoint is added.
Intake staff continue through existing authorized care/enrollment workflows.

Referral bodies and parser errors are withheld from generic request/error logs.
Care entry pages and private review paths are excluded from website analytics;
form inputs are not copied to browser storage. API responses are no-store and
no-referrer. Direct public page shells also set no-referrer, and referral pages
have noindex metadata/headers and are excluded from the ITSCO sitemap.

## Protected referral fax

Numbers come only from the existing `faxReferralRoutes` policy, matched to the
site's own agency. Its tracked default routes are ITSCO (719) 431-8895, Next
Level Up (719) 750-0350 and The Inner Strength Institute (719) 302-2551. This is
source configuration, not a live routing/delivery verification.

The policy returns no line unless Notifyre token/webhook configuration, a BAA
reference and a referral/documents KMS key are present. Optional
`NOTIFYRE_REFERRAL_FAX_ROUTES_JSON` supplies validated per-agency overrides.
Only a line returned by that policy receives the `HIPAA-protected referral fax`
label. Sites without a configured protected line show contact options. Do not
invent numbers or publish a blanket certification claim. The release owner must
verify the actual line, routing, BAA and operational safeguards before sign-off.

## Release prerequisites

- Reconcile the feature branch with the separate release chat's combined source.
  Nearby concurrent fax-intake work may overlap server registration,
  `TicketDeskView.vue` and support ticket source labels. Retain both features.
- Apply `database/migrations/1887_public_care_referrals.sql` before accepting
  submissions. It adds two tables, not a patient-record backfill. Check for a
  migration-number collision in concurrent work and renumber coherently if needed.
  No database migration or production data operation was run by this task.
- The backend runtime needs access to `REFERRAL_KMS_KEY` or `DOCUMENTS_KMS_KEY`
  through the established KMS/IAM setup. Keep key/credential values in the
  established secret/configuration system; never put them in this document.
- Configure the existing CAPTCHA site key plus its secret or Enterprise backend
  verification configuration. Allow the public website domains and the
  `public_care_referral` action. No QA bypass is added.
- Use each website's actual active agency slug/portal alias and published service
  and program setup. A website alone does not activate an unconfigured tenant.
- Preserve the existing same-origin `/api` proxy on all six care website hosts.
  Rebuild paired frontend/backend through the release chat. The public-domain
  emitter creates exact Nginx locations and care HTML shells during the build.
- After a full frontend build, run `node frontend/scripts/check-public-care-build.mjs`.
  This checks shell metadata, exact-location uniqueness and the sitemap policy;
  the release environment must also execute its ordinary Nginx/config checks.

## Validation and remaining acceptance

Backend: 86 tests passed across eight files, including real authentication guard
coverage, mocked encryption/database transactions, tenant isolation, exact
attestations, duplicate-race recovery, access audit failure and parser/log safety.
Frontend: 110 passed, two failed across eleven files. Both failures are in the
existing `ItscoPublicWebsite.test.js` provider-directory background-availability
cases; both reproduce against the unchanged base ITSCO component. Their fixture/
directory behavior needs separate reconciliation; they are not marked passed.
No tests were skipped within those runs.

The actual care-entry component and application stylesheet were bundled in a
small production-mode harness. A local isolated browser passed 24 checks across
six brands, desktop/phone layout, native form validation and one synthetic mocked
submission/receipt. No production account or browser session was used. Source
checks parsed 23 JavaScript files and compiled 15 changed Vue scripts/templates;
`git diff --check` passed. Twelve generated care page shells and their direct
Nginx paths/metadata passed the artifact check using a small test app shell.

NOT RUN: full application frontend build, live MySQL migration/transaction/KMS
execution, Nginx binary validation, real CAPTCHA, actual fax receipt, live staff
queue/end-to-end referral acceptance and deployment/readiness verification.
No production reads, writes, submissions or outbound messages were performed.
Screenshots, commands/results, baseline evidence and release handoff are retained
in `deliverables/public-care-entry-2026-11-28` in the shared workspace.

## Guidance used

HHS permits provider-to-provider treatment referrals without a separate HIPAA
patient authorization where the treatment exception applies, while requiring
reasonable safeguards. That is not a universal rule for school or other
referrers, specially protected records, or other applicable laws. The form asks
for whatever authority/permission is required and leaves verification and any
additional releases to the authorized intake workflow.

- [HHS: treatment information by fax, email or phone](https://www.hhs.gov/hipaa/for-professionals/faq/482/does-hipaa-permit-a-doctor-to-share-patient-information-for-treatment-over-the-phone/index.html)
- [HHS: confirming fax numbers and protecting faxed information](https://www.hhs.gov/hipaa/for-professionals/faq/can-a-physicians-office-fax-patient-medical-information-to-another-physicans-office/index.html)
- [HHS: cloud service safeguards and business associate agreements](https://www.hhs.gov/hipaa/for-professionals/special-topics/health-information-technology/cloud-computing/index.html)
