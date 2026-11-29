# One agency SMS campaign and affiliated-agency contact cards

Branch: `codex/client-sms-campaign-contacts-20261128`.
Parent/dependency: `667de777ac34800750e94d8c5f0eeab1158e312a`, the earlier SMS opt-in feature being handled by the separate release chat. The chat receipt supplies this follow-up's final commit. Integrate this follow-up after that parent; if the parent was cherry-picked into the release, apply only the follow-up commit.

## Corrected behavior

This follow-up supersedes the earlier handoff's requirement for a second, separately documented provider opt-in on an imported SMS Yes. The agency has one client texting campaign served by two numbers.

- An explicit imported Text/SMS Yes covers both appointment reminders/support and provider texting. Phone presence alone never supplies consent. Explicit category declines, later application choices, revoked access and account STOP remain effective. A provider-source Yes also covers the campaign when no reminder choice was supplied; an explicit No Reminders remains a category decline.
- Eligible imports attempt activation immediately through the chart/account import workflow, scoped to the importing agency. Accounts awaiting normal verification keep their saved evidence and can activate on normal portal entry without another consent agreement.
- Previously active reminder-only imports can acquire their missing provider permission and provider-line confirmation. The original reminder confirmation is retained, confirmations receive append-only automation audit entries, and an uncertain provider confirmation does not deactivate existing reminder consent or cause blind retries.
- START sent to either registered client texting line grants both client purposes for that agency campaign. Delivery still requires the corresponding registered, active sender and the recipient's current authorized relationship.
- A fresh affirmative portal/email/enrollment agreement can restore an older category-only opt-out. Account-wide carrier STOP still requires START from the saved phone. Retrying an old request cannot overwrite a later reminder preference.

## Portal contacts and controls

Guardian/family and personal client portals show contact cards for affiliated agencies. Siblings share one card per agency. Public contact information remains available to restricted profiles, with private messaging/enrollment controls withheld when access is restricted.

The cards list:

1. Main phone first, with extensions **0 — main/default**, **1 — support**, **2 — billing**.
2. Appointment reminders and support texting number, with its own turn-off control.
3. Provider texting number, explaining non-urgent use during the provider's office hours and availability.
4. Fax, support email and existing support hours.

The cards link to the agency's HIPAA privacy notice and retain the standard SMS privacy disclosure. Each agency has one agreement button to opt into both numbers at the recipient's saved phone, across displayed authorized profiles. It also requests reminder delivery inside the consent transaction, preserving email, billing and insurance choices. Turning off one category leaves the other category and email preferences alone. STOP displays a START action instead of a web restart button.

SMS numbers come from the selected agency's configured `smsReminderNumberId` and `smsSharedCareNumberId`, joined with agency ownership and active-number checks. Fax comes from the existing public fax routing configuration, independently of carrier availability. Displaying the fax number does not enable fax delivery; existing credential, encryption and BAA gates remain in place. Main phone/email retain the established configured/public-profile fallback. Missing numbers are identified as unlisted rather than borrowed from another agency.

## Validation

Suite counts overlap.

| Check | Result |
| --- | --- |
| `node frontend/node_modules/vitest/vitest.mjs run --config backend/vitest.client-text-consent.config.js` | 20 files, 285 tests passed |
| `NODE_OPTIONS=--experimental-sqlite node frontend/node_modules/vitest/vitest.mjs run --config backend/vitest.sms-start.config.js` | 15 files, 285 tests passed |
| `node frontend/node_modules/vitest/vitest.mjs run --config frontend/vitest.client-text-consent.config.js` | 6 files, 57 tests passed |
| `node frontend/node_modules/vitest/vitest.mjs run --config frontend/vitest.dependent-portal.config.js` | 4 files, 18 tests passed |
| `node frontend/node_modules/vitest/vitest.mjs run --config backend/vitest.verbal-sms-mysql.config.js` | 10 tests skipped; no local MySQL/Docker test server and `MOBILE_MYSQL_TEST` not enabled |
| Frontend production Vite build, 8 GiB Node heap | Passed in 1m41s; existing chunk-size and mixed import warnings |
| Changed JavaScript syntax and `git diff --check` | Passed |

The build command, from `frontend/`, was:

```sh
NODE_OPTIONS=--max-old-space-size=8192 node node_modules/vite/bin/vite.js build --outDir /private/tmp/pt-sms-campaign-vite-dist
```

An intermediate test caught different timestamps being generated for a single consent and its preferences callback; the implementation now uses one agreement timestamp. The limited personal-portal test was updated to permit the new public contact read while continuing to prohibit private enrollment/care reads. No unresolved test or build failures remain.

Actual MySQL execution, live carrier delivery, the complete static-site packaging chain and native/mobile binary builds were not run. No production application sign-in, production read/write, real message, deployment workflow or deployment cancellation was performed by this chat.

## Later-release requirements

- Integrate after the parent feature and deploy the backend/frontend pair together. The new contact-card controls use the recipient-scoped SMS consent/category endpoints and added contact/status fields.
- No new migration or secret is introduced here. Migration `1892_imported_provider_text_consent.sql` remains a dependency from the parent release; preserve the original imported source fields even though provider consent is no longer a second subscription requirement.
- Verify each agency's two assigned numbers belong to its one registered Notifyre campaign, with reminders/support and provider texting disclosed. Existing campaign, number-linking, transport, recipient and verbal-script approval checks remain required.
- Verify main phone, SMS assignments and fax routing for ITSCO, NLU and The Inner Strength Institute through the authorized release workflow. No contact or production configuration was changed here.
- Perform the skipped MySQL and authorized live readiness checks in the separate release chat. Verify both confirmations, category-only off/on, account STOP/START and the exact affiliated agency's contact numbers.

Awaiting the separate release chat. Not deployed.
