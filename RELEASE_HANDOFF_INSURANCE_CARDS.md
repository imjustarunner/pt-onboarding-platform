# AuricWell insurance-card workflow

## Message for the release coordinator

Please review `codex/insurance-card-review-20261211`. The tested application commit is `985bee971a2efe0e17a275645ac285eb58107d94`, based on `19dfc97062db315e2b27f99ac76fe8c801666301`. Remote main matched that base before publication. Read-only Cloud Run inspection on December 11, 2026 showed 100% traffic on `onboarding-backend-op19dfc97062db` and `onboarding-frontend-op19dfc97062db` in `ptonboard-dev/us-west3`.

A fictional family completed the guardian and billing screens locally. Two uploads produced one assigned ticket and one in-app notification in the SQL workflow. The guardian could return to the right child’s receipt. The reviewer could open the stored image and PDF, copy or correct the submitted information, match a payer, save coverage, request a specific replacement, finish the review and inspect simulated eligibility history. A restricted biller saw routing information. The read-only historical report identifies submissions the office can review using cards already on file.

Please obtain the owner’s approval before any deployment, production write, historical repair, external communication or live eligibility inquiry. Staging, remote release CI, a production reconciliation count and production behavior on this candidate are unverified. The test exceptions below belong in the release decision.

## Where each person goes

| Person | Click path and expected result |
| --- | --- |
| Guardian | Sign in → select the child → **Billing & insurance** → **Insurance cards**. Each side shows its receipt. **Tasks & documents** → **Insurance cards · view receipt or supply a replacement** leads back to it. A request names the affected side and gives the reviewer’s reason. Payment-method setup is separate. |
| Biller | **Billing Workspace** → select the practice → **Insurance card follow-up**. The default shows received submissions awaiting review. A biller outside the designated team sees status and routing. The client chart’s **Pending tasks** opens the same profile. |
| Designated reviewer | Open the submission or its linked ticket → **Review coverage for [child]**. Open either card, review the proposed details, match the directory payer, then **Save insurance information**. Use **Complete [field]** for a verification blocker. Enter a review note and choose **Approve cards and finish review** or choose a side and **Request replacement**. **Show → All policies on this page** includes completed reviews. |
| Administrator | **Billing Workspace** → choose the practice → **Insurance card follow-up** → **Assigned review team**. This is the effective roster. It combines the existing designated identities in `backend/src/services/insuranceCards/scope.js` with active practice billing access. A general billing grant alone does not add someone to that roster. The ticket has one named assignee when eligible reviewers exist. An empty roster is shown as **Unassigned**. |
| Staff portal preview | In the client chart, open **View as portal** for the authorized guardian and child. Use **Billing & insurance**, or the receipt link in **Tasks & documents**. Received sides, status and replacement requests appear in this read-only projection. |

## Causes and boundaries verified on the baseline

| Observation | First confirmed divergence and correction |
| --- | --- |
| Missing or restricted office work | Workspace visibility used a reminder-related enablement value as a proxy for image review. Refresh and upload tracked profile state, without a durable assigned ticket and personal notification for the submitted set. The candidate checks the designated reviewer and agency independently, persists one receipt/ticket per practice, profile and policy cycle, and posts a single notification to its assigned reviewer in that transaction. Eligible reviewers are selected in stable roster order using the profile ID. Historic unassigned work remains visible for routing. The real reporting account’s entitlement was not inspected. |
| Guardian could not find what was sent | Both sides survived refresh on the baseline. Documents and staff preview lacked the corresponding discoverable receipt. The candidate links the selected child’s two routes, reads receipt state without mutating it, and exposes a scoped read-only projection in preview. The existing clinical portal shell supplies practice branding and desktop/mobile layouts. |
| **View** downloaded evidence | The baseline editor created a download link. The contemporary task viewer already opened a private preview. Editor, chart and task now render authenticated images or PDFs in-page, with object URLs discarded when closed. The editor preserves typed fields while viewing. Stored evidence that fails document or encryption checks requires office storage review. |
| Partial form or unmatched payer | The submitted policy, newly selected local files, responsible-party record and configured payer were separate sources. The candidate previews proposed data, fills missing values, preserves differences for review, and uses the saved responsible person’s own address. The stored card reader can propose additional fields. A unique active directory match supplies its recorded category and routes. A broad name or ambiguous match requires an explicit selection. If the directory has no validated category, billing must choose it. |
| Assignment of payment | This is the provider or practice’s decision. Authorized billing staff record it on the insurance form after confirming the agreement. It persists as `acceptAssignment`. Claim construction requires a Boolean and maps it to `accept_assign` as Y or N. No validated practice/provider/payer default was found in this path. |
| Ambiguous save and open chart task | Coverage save, image approval and eligibility are distinct. The editor now shows save feedback beside the button, the policy saved and outstanding work. Approval version-checks the submitted images and closes the linked ticket. A generic ticket reply or close cannot substitute for review. Repeated approval does not add a second completion. |
| Note header changed after coverage save | The draft session header read the client’s current payer label without the visit date. It now reads the primary coverage label for the service date. An earlier date outside the recorded interval shows no confirmed payer. A label without a known start date is marked unconfirmed. The chart may lack a previous policy for historical reconstruction. Signed clinical content and submitted claims use their own records. |
| Eligibility blockers and duplicate transmission | The policy check already existed. Its generic eligibility error left billing to find the missing saved values. Readiness now points to fields for the selected policy, distinguishes office and date selection, and prevents checks against unsaved edits. The normal metered pathway serializes an identical inquiry across manual and background requests. In-flight and uncertain reservations block retries. A returned inquiry blocks an immediate duplicate for two minutes. |

## Already-submitted cards

From the selected practice’s **Insurance card follow-up**, open **Previously submitted cards → Preview reconciliation**. The report runs a consistent MySQL read-only transaction. It returns aggregate counts and proposed actions. A profile can appear under several reasons. It does not dispatch notifications, query a payer, fetch card pixels or apply repairs. The production count is unknown.

The dedicated historical fixture contained three complete, older submissions. Both runs returned the same report.

| Reason | Fictional submissions |
| --- | ---: |
| Missing current review link | 2 |
| Stale review cycle | 1 |
| Possible duplicate completion | 1 |
| Incomplete saved coverage or payer match | 2 |
| No assigned eligible reviewer for actionable review | 2 |
| Existing coverage matched | 1 |
| Review already completed | 1 |
| Incomplete images, replacement outstanding, or missing child link | 0 each |

The encrypted coverage, profiles, reviews, receipt rows, signed-note control and submitted-claim control were identical before and after both reads. These fixture counts must not be used for staffing estimates.

For a separately approved repair, a scoped reviewer should confirm the child, policy cycle, saved card versions and roster, then link one review only where missing. Recheck the same bounded set immediately before writing. Retain valid coverage, completed reviews and original audit events. Flag ambiguous matches and repeated transitions for human review. Run the report again afterward. The branch includes the preview only.

## Validation

Run from the repository root with the repository's frontend and backend dependencies. The Chrome fixture uses the shipped Login, Guardian Portal, Billing Workspace and staff preview components, the real client-side auth store, a local synthetic API transport and blocked external browser requests. The separate MySQL test exercises actual service transactions. No deployed full-stack session or clearinghouse call is represented by either test.

| Command | Local result |
| --- | --- |
| `node frontend/tests/insurance-card-workflow/browser.mjs --baseline` | On baseline source with the fixture supplied separately, both sides persisted, the reviewer saw a restriction with reminders disabled, and editor **View** produced one download. |
| `node frontend/tests/insurance-card-workflow/browser.mjs --portals` | Passed on the candidate. Guardian upload, refresh and re-login, document link, read-only preview, desktop and 390-pixel mobile viewport, reviewer and restricted biller, inline image/PDF, stored-card reader proposal, separate responsible address, unresolved assignment choice, unique and ambiguous payer, failed save/retry, exact focus, persistence, side replacement, completion and simulated active/inactive/unavailable responses. Zero downloads and zero unhandled page errors. |
| `node --test backend/src/services/__tests__/billingFollowup.mysql.test.js` | 1 passed, 0 skipped on the disposable MySQL database. Covered concurrent uploads, one assigned ticket/notification, duplicate approval, replacement, revoked and cross-practice access, historical reconciliation and simultaneous manual/automatic reservation. Use the synthetic environment from `.github/workflows/billing-followup.yml`, including `BILLING_FOLLOWUP_MYSQL_TEST=1`, `SKIP_DB_CONNECT=1`, and both database configs targeting `127.0.0.1:33316/family_billing_test`. This suite resets that fixture database. |
| `node --test backend/src/services/__tests__/insuranceCards.policy.test.js backend/src/services/__tests__/insuranceCardHistory.test.js` | 10 passed. Includes effective-date boundaries and both primary and secondary readiness. |
| `frontend/node_modules/.bin/vitest run --config backend/vitest.billing-followup.config.js` | 92 passed. |
| `frontend/node_modules/.bin/vitest run --config frontend/vitest.billing-review-followup.config.js` | 77 passed. |
| `frontend/node_modules/.bin/vitest run --config frontend/vitest.family-refinement.config.js` | 231 passed. |
| `frontend/node_modules/.bin/vitest run --config frontend/vitest.guardian-contact.config.js ResponsibleBillingParty` | 1 passed. |
| `frontend/node_modules/.bin/vitest run --config backend/vitest.insurance-verification.config.js` | 180 passed, 1 skipped. The existing dedicated automation-settings SQL test expects its own database connection. Concurrent inquiry reservations ran in the separate SQL suite above. |
| `frontend/node_modules/.bin/vitest run --config frontend/vitest.auricwell-portal-fixes.config.js` | 85 passed, 1 failed. The existing login-handoff expectation rejects a same-origin short AuricWell route that the current base intentionally normalizes on the central host. Both the tested helper and its assertion match base. Keep this finding visible in release CI. |
| `git diff --cached --check` | Passed before commit. The Vue compiler also parsed and compiled all 14 changed Vue files. |

Earlier wider frontend runs stopped during collection because the sparse checkout omitted branding assets. Restoring those exact base assets allowed collection. Earlier SQL fixture runs logged a missing table while a test-only automation setting remained enabled after the concurrency check. The final SQL run restored that setting and passed without those warnings.

## Staging walkthrough and release controls

1. After deployment approval, verify main, paired serving revisions, current migration ledger and physical schema. The proposed main-database migration is `database/migrations/1962_insurance_card_review_receipts.sql`, SHA-256 `c1e64570e5e39548b0feb5c8fdcdca99ca4277c2b2f178e855838279e442f320`. It creates the receipt table, unique ticket link and nullable indexed eligibility inquiry hash. Apply it before starting candidate backend instances or workers. No new credentials, cloud permissions, vendor configuration or roster members are needed for this implementation.
2. In a synthetic staging practice with controlled eligibility workers and outbound transports, sign in normally as the guardian, upload two fictional sides, refresh and sign in again. Check the selected child’s receipt from Billing and Documents and compare the staff preview.
3. Open Billing Workspace as the designated reviewer and as a restricted biller. Expect one assigned ticket and one internal notification in that practice. From the ticket, confirm on-screen PNG/PDF previews and compare review-team access. Request one replacement and verify the guardian sees the side and reason. After replacement, save a mapped policy, reopen it, finish review and check the guardian, chart, ticket and queue.
4. Check the missing-field shortcut, office and visit date using a payer simulator. Compare active, inactive and unavailable results with the stored history. Confirm a failed inquiry leaves image review unchanged. Run historical reconciliation twice with static fixtures and compare counts.
5. Proposed recovery target is the paired base revisions listed above. Keep the additive schema and audit history. Before shifting traffic back, stop candidate workers accepting new items and inspect any active reservations, newly assigned tickets and receipt rows. The older backend does not enforce the new cross-source inquiry deduplication or synchronize these tickets. Hold overlapping inquiry paths until the coordinator verifies compatibility. Keep historical repair, claim submission and live eligibility separately authorized.
