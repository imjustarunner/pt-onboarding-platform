# Kimi agency launch readiness — release handoff

Branch: `codex/kimi-launch-readiness-20261129`.
Base: `f479a0bc0b61bc873226cc961c0d8ea199e5a67e` (`origin/main` when implementation began).
The accompanying chat receipt records the full pushed feature commit SHA.

**Awaiting the separate release chat. Not deployed.**

## Scope and behavior

- Kimi's existing `life_coach` organization is a root agency. Agency directory filters and user agency assignments now show it alongside ordinary agencies. Keeping that storage type preserves her coaching dashboard and client portal.
- An active owner with an active membership administers only their own independent practice. The server derives the local `admin` role from current ownership; it does not rewrite the employee's global role, another company's permissions, or old audit events. The route guard uses the matching display permission.
- Migration `1895_kimi_agency_client_categories.sql` enables `mental_health`, `learning`, and `coaching` business types and grants the owner the matching practice categories. It creates and affiliates `kimi-clinical` and `kimi-learning` child workspaces. Clients created in those workspaces retain their Clinical and Learning categories; the coaching root supplies the existing Coaching chart category and coaching portal.
- Client creation labels the coaching lane as Coaching and selects its nonclinical storage class when the coaching practice is selected. The existing chart-type/service framework remains authoritative; no new client-type ENUM is introduced.
- Consultation visitors can use published video openings or send preferred times without an opening. Phone/in-person requests use the same inquiry form. The inquiry no longer requires documents, repeats contact fields, requires a phone contrary to its configuration, or waits for an absent PDF.
- Document-free coaching inquiries require the original browser session and the configured adult/scope choices. Finalization saves the submission, returns a direct receipt, and notifies the practice owner with a public-source actor. Repeat finalization returns the saved receipt. A notification failure does not discard the inquiry.
- Agency setup shows the latest 20 completed inquiries, including contact details, goals, format, package interest and preferred times. It reads contacts through the encryption-aware submission model after selecting IDs within the authorized tenant. The owner can contact the person to arrange a time. An inquiry does not reserve a calendar slot, create an account/client, or authorize payment.
- `/kimi/admin/business-account` includes configuration checks and links for availability, intake, documents, rates, packages, email and testing. Agency setup is linked from the coaching dashboard, navigation and My Account. Configuration checks distinguish saved settings from verified delivery/current openings.
- Existing goal-focused coaching questions and the three original participation, privacy/virtual-session, and fees/package agreements are retained. Coaching enrollment still requires its signatures and does not inherit clinical questionnaires. Existing NLU enrollment links remain separate.
- Added a compact KC/leaf SVG mark for browser tabs, custom-domain branding and the practitioner sidebar. Existing Kimi logos and website copy remain editable.
- The shared birthdate input accepts eight digits as MMDDYYYY and adds slashes. Pasted US/ISO dates work, impossible dates are rejected, editing clears stale valid values, and deleting separators does not trap the cursor. This covers the office/school enrollment, household and insurance fields already using the shared component.

## Release requirements

The separate release coordinator integrates this branch and deploys the paired backend/frontend release through the established process for `ptonboard-dev/us-west3`, `onboarding-backend` and `onboarding-frontend`.

Apply migration **1895** after the existing Kimi seed migrations **1443–1447** and the current main migrations. It is guarded to the existing `kimi` root with owner 532 and is idempotent. It does not move client records, create login credentials, alter NLU payroll/clinical assignments, or publish new clinical/learning services or invented availability. Existing edited intake/document content is not overwritten. Do not regenerate or reapply the original seed generator as a repair.

No new environment variables or secrets are required for these code changes. Use the existing encryption, notification and agency-access infrastructure. Do not impersonate an application user to verify the release. Confirm the agency-access rollout is enabled through the established release checks; owner administration uses that existing enforcement layer.

Check that the active coaching enrollment still references three active, agency-owned agreements. The new setup page reports configuration gaps. The clinical and learning workspaces are configuration lanes, not a migration of NLU clients, credentials, supervision or billing arrangements.

## Connect support@kimicain.com in Google Workspace

These are instructions for the authorized Workspace/DNS administrator; no Workspace, DNS or production mail settings were changed by this implementation.

1. In Google Admin, open **Account → Domains → Manage domains → Add a domain**. Add `kimicain.com` as a **secondary domain** for the separate practice and verify ownership using Google's TXT value. If already added and verified, reuse it. Google explains the [secondary-domain and alias-domain choices](https://knowledge.workspace.google.com/admin/domains/add-a-user-alias-domain-or-secondary-domain).
2. Activate Gmail for that domain using the MX values in Google's setup wizard. Keep the website's host records. Follow Google's current [MX setup](https://support.google.com/a/answer/174125), [SPF guidance](https://support.google.com/a/answer/33786), [DKIM setup](https://support.google.com/a/answer/180504) and [DMARC guidance](https://support.google.com/a/answer/2466580). Verification and email routing are distinct steps.
3. Create a monitored `support@kimicain.com` address as an appropriate mailbox, group or alias, with Kimi and the approved support readers receiving replies. An alias is not a separate sign-in account. See [Google's alias instructions](https://knowledge.workspace.google.com/admin/users/add-or-delete-an-alternate-email-address-email-alias).
4. Have the Workspace administrator authorize `support@kimicain.com` as an accepted **Send mail as** address on the app's established authorized sending mailbox/relay. Use the normal verification process; do not change the app transport to Kimi's personal login or obtain her password/session. Gmail must report the alias's verification status as `accepted`; an app identity row or Reply-To field does not establish this. See [Gmail Send mail as](https://support.google.com/mail/answer/22370) and the [sendAs resource](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.sendAs).
5. In the app, select **Kimi Cain Life Coaching → Settings → System → Email Settings**. Add an active sender identity scoped to Kimi's agency, using From/Reply-To `support@kimicain.com`, display name `Kimi Cain Life Coaching`, and the appropriate intake identity. Select it as this agency's default sender and applicable intake notification sender. Do not change platform defaults or other agencies' senders.
6. From the authorized settings workflow, send a practice test, verify the received From/Reply-To and the return path, and reply to confirm that support receives inbound mail. Record the delivery reference for the release receipt. This live delivery step remains unverified here.

## Test addresses and Kimi's normal sign-in checks

Use distinct app form addresses such as `kimi-consultation-01@example.com` and `kimi-enrollment-01@example.com`. Existing outbound logic redirects app-generated mail for those addresses to **testing@itsco.health** and labels the original recipient in the subject. It covers To/Cc/Bcc. This is an application delivery rule, not internet mail forwarding for example.com. No email was sent during implementation.

An unscheduled inquiry gives an on-screen receipt and an agency setup entry; it does not claim that a confirmation email was delivered. Security-code forwarding remains prohibited by the existing transport. If an authenticated portal test requires a real email verification, Kimi completes the normal sign-in flow using an approved real test mailbox/alias. Agents do not retrieve or use her credentials.

After release, Kimi signs in using her existing account and selects her agency. She should:

1. Open Agency setup and review the three client categories, business details and agreements.
2. Submit one unscheduled synthetic inquiry, see its receipt, and find it under **Agency setup → Consultation requests**. Its notification opens the correct practice even when another agency was selected.
3. Publish actual coaching intake availability and request one listed video time. Confirm it through her own scheduling workflow.
4. Enroll a synthetic coaching client, review/sign all three agreements, and confirm the Coaching category and appropriate account information. Use the client record's existing portal invitation controls to create/link that client's own account, then open it through normal sign-in. Inquiry submission does not create a client login.
5. Confirm that the Clinical and Learning workspaces and service categories appear separately. Existing NLU client records remain in NLU.
6. On an iPhone, enter a date using only digits, edit it, and retry an expired verification challenge. The fix retains CAPTCHA enforcement and does not bypass challenges.

## Validation and limitations

Final targeted checks:

- Frontend: `node frontend/node_modules/vitest/vitest.mjs run --config frontend/vitest.kimi-readiness.config.js` — **100 passed**, including the inquiry completion/receipt, required signatures/choices, DOB editing/paste, CAPTCHA lifecycle, KC branding, setup/inquiry rendering, notification navigation, business account and client creation regressions.
- Backend: `SKIP_DB_CONNECT=1 node frontend/node_modules/vitest/vitest.mjs run --config backend/vitest.kimi-readiness.config.js` — **76 passed**, including session-scoped/idempotent document-free finalization, notification failure recovery, encrypted inquiry reads, owner attribution and agency access boundaries.
- Existing Node suites for the Kimi coaching seed/catalog boundaries and example-address recipient rewriting — **14 passed**; database connections were pointed to an unused local port for fail-closed fixture fallbacks.
- Isolated MySQL 9.5 socket tests for the new migration and agency access — **14 passed**, **0 skipped**. The migration was applied twice to synthetic data. Ownership was exercised against the actual access resolver, including loss of ownership and another tenant's preserved role.
- Full frontend production build: `NODE_OPTIONS=--max-old-space-size=8192 npm run build --prefix frontend`.
- `git diff --check` and syntax checks on the changed backend controller/routes passed.

The initial frontend build exhausted Node's default heap; the larger-heap build succeeded. The sandboxed MySQL initializer initially crashed; the disposable local server and all database tests succeeded with approved local execution and networking disabled. An early scheduling test was invoked with Node instead of Vitest; it passed under its correct runner. Development test failures in DOB caret editing, optional inquiry phone validation and an outdated NLU favicon assertion were corrected. No final targeted test failures remain.

Not executed: deployment or deployment workflows, production migrations/data changes, production application authentication, real mail delivery/DNS changes, live calendar publication, physical iPhone/Safari testing, and the entire repository-wide test suite. The CAPTCHA lifecycle is covered by mocked browser tests; actual Google challenges still require signed-in/device testing after release. No application's human/superadmin identity was used.

The temporary checkout, local database and reproducible build output are removed after the feature branch is safely pushed. The existing shared main checkout and its unrelated work are preserved.
