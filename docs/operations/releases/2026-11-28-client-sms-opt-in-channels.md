# Client texting opt-in release handoff

Branch: `codex/client-sms-opt-in-channels-20261128`

Implementation base: `1795382111de926f8f402c745345e5ece218b568` (`origin/main` at final review). The branch retains the unrelated backend packaging fix added during implementation.
The chat handoff supplies the exact final commit. Integration, production approval, deployment and live readiness belong to the separate release chat.

## Behavior

- The active family Preferences screen displays the combined appointment-reminder/direct-provider-texting disclosure and activates on an affirmative confirmation. Every displayed profile is authorized independently. One agency agreement records a grant for each authorized profile and shares one confirmation per configured number.
- The recipient's email `/text` link is read-only on GET. One confirmation POST records both text purposes and the displayed client's email choices. It must match the recipient's current saved phone and invitation revision; it cannot change the account phone, another recipient or another client's preferences.
- Signed enrollment offers one Yes/No for both disclosed texting purposes, with English and Spanish disclosures. Finalization and the legacy submit endpoint attempt activation after account linking. Normal portal entry retries eligible signed enrollment. Legacy reminder-only signatures retain their original meaning.
- Documented combined verbal consent retains its existing immutable attestation, sender approval, exact disclosure, recipient and phone checks. The status reader recognizes the new affirmative sources. Combined verbal activation and independent confirmations are covered by regression tests.
- Authenticated SMS START retains its phone ledger and current relationship checks. The application adds purpose-specific confirmations from the configured reminder and provider lines when the grant is currently usable. Carrier-owned keyword acknowledgements remain carrier-owned.
- Explicit TherapyNotes/contact imports preserve reminder choices. Provider consent must be separately documented using `Provider Texting Consent` or `Provider SMS Consent` in the pasted contact source. A reminder preference alone never grants direct provider texting. Provider-only consent is supported without enabling reminders. New imported provider evidence is retained separately; historical imports are not automatically promoted.
- STOP remains account-wide for Notifyre. NOREMIND stops appointment reminders and NOPROVIDER stops provider texts. Web/portal/verbal/import confirmation cannot clear an existing STOP or category opt-out. Later signed declines, phone changes, revoked relationships and inactive clients block the appropriate grants at delivery.
- New consent and confirmation audit rows use a NULL human actor and explicit automation metadata. Recipient IDs are targets, not audit actors. Original permission events remain append-only. Unknown confirmation delivery is reported for review and is not blindly resent on a repeated request.

## Validation

Commands are run from the repository root unless stated otherwise. Suite counts overlap.

| Check | Result |
| --- | --- |
| `node frontend/node_modules/vitest/vitest.mjs run --config backend/vitest.client-text-consent.config.js` | 17 files, 253 tests passed |
| `NODE_OPTIONS=--experimental-sqlite node frontend/node_modules/vitest/vitest.mjs run --config backend/vitest.sms-start.config.js` | 15 files, 273 tests passed |
| `node frontend/node_modules/vitest/vitest.mjs run --config frontend/vitest.client-text-consent.config.js` | 4 files, 38 tests passed |
| `node frontend/node_modules/vitest/vitest.mjs run --config backend/vitest.verbal-sms-mysql.config.js` | 1 file, 10 tests skipped; `MOBILE_MYSQL_TEST` was not enabled and no local MySQL test server/Docker daemon was available |
| Frontend Vite production bundle, 8 GiB Node heap | Passed; existing chunk-size warnings |
| Changed JavaScript syntax and `git diff --check` | Passed |

The initial frontend build exhausted Node's default heap. The successful command is run in `frontend/`:

```sh
NODE_OPTIONS=--max-old-space-size=8192 node node_modules/vite/bin/vite.js build --outDir /private/tmp/pt-client-sms-vite-dist --emptyOutDir
```

The broad SMS suite initially failed to load `node:sqlite` under Node 22.12. Passing `--experimental-sqlite` through `NODE_OPTIONS` enabled the worker processes and the final suite passed. No unresolved unit-test failures remain.

The complete `npm run build` static-site packaging chain, native/mobile builds, MySQL migration execution and live carrier delivery were not run. This change modifies the application bundle and backend; no static-site assets or dependencies were changed. No production reads, writes, application sign-ins, messages or deployment workflows were performed.

## Release requirements

1. Apply `1892_imported_provider_text_consent.sql` before deploying the backend. It adds nullable `source_provider_consent` to `imported_guardian_notification_choices`; there is no consent backfill. Validate the migration on MySQL 8 in the integration environment. Retain this additive column if rolling back application code.
2. Integrate and deploy the backend and frontend together: the portal consent endpoint now requires affirmative disclosure/version/phone evidence rather than returning a separate review-form path. Old already-pending encrypted quick-START requests retain their original compatibility path.
3. For ITSCO, NLU and The Inner Strength Institute, verify each agency's existing `NOTIFYRE_CLIENT_CAMPAIGNS_JSON` mapping and distinct `smsReminderNumberId`/`smsSharedCareNumberId` settings. Both assigned numbers must have active, linked, approved Notifyre registrations for their purpose. Existing Notifyre credentials, BAA and transport readiness gates remain required; no new secrets are introduced.
4. Combined verbal activation still requires the recorded carrier approval on each configured number: `verbalClientTextConsentApproved: true` and `verbalClientTextConsentVersion: "2026-11-28.2"`. Per-purpose legacy verbal approvals remain supported. A generic active campaign alone does not prove approval of the current combined script. This chat did not inspect or change production configuration or the referenced carrier screenshots. An authorized operator must verify the carrier evidence through the normal access path; automation must not assume an application superadministrator identity.
5. Direct START enrollment requires the existing `allowRestart: true` configuration and no legacy `startEnrollment` override. Verify actual configured numbers and keyword ownership during the paired release's controlled recipient checks.
6. Existing imported direct-provider grants without explicit provider evidence become unusable for that purpose. Obtain a fresh affirmative agreement or record genuine source evidence through the authorized workflow; do not infer or backfill it from reminder preferences.
7. Run the MySQL-backed verbal suite with a disposable test database, verify the additive migration, and perform authorized live readiness checks for each configured line and opt-out keyword in the separate release chat.

Awaiting the separate release chat. Not deployed.
