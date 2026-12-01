# Provider access to recipient preferences and verbal consent

Feature branch `codex/provider-recipient-consent-20261201` is based on `f7f8becc4033a59ea849a8398293f65694735ad6` from main. The original two-number campaign work is already in the ancestry. The chat receipt supplies this feature's exact commit.

## Audit findings and behavior

| Flow | Result |
| --- | --- |
| Provider chart | The existing consent tool was restricted to account support. Assigned providers can now open the same tool from Communications or the chart overview. An active service assignment is scoped to its agency. Legacy school and primary assignments are scoped to the chart's primary agency. |
| Recipient preferences | The chart lists the adult client where eligible, each eligible guardian, and separately signed-up additional reminder contacts. Staff can see the selected person's appointment email and text settings, provider texting status and available consent source. |
| Appointment reminders | The appointment belongs to the client. Delivery to a linked guardian uses that guardian's current account email and phone, their own choices and their own recorded permission. A removed guardian destination never falls back to an old intake address or phone. A chart email toggle does not supply the guardian's choice. Additional signed-up contacts keep their independently authorized reminder route. A shared destination is deduplicated by the scheduler and cannot bypass a matching guardian's explicit off choice. |
| Verbal agreement | In the client chart, choose the person, read the approved agreement, confirm their identity and control of the saved phone, and record the actual time of the agreement. The two-number campaign can use one disclosure and one submit. If both separate scripts are approved while the combined script awaits approval, the tool presents the approved separate scripts for the same form submission. |
| Consent evidence | Provider attestation uses the same permission ledger and final send checks as portal confirmation, email confirmation, signed enrollment, carrier START, and explicit imports. The original evidence remains attributable to its source. An additional reminder contact can use the existing recipient invitation and opt-in path. |
| Conflicts and retries | A missing approval leaves the attestation pending. Consent is tied to the recipient, current phone, client, agency, purpose and script. STOP and category opt-outs remain enforceable. A newer guardian preference that turns reminder texts off blocks activation of old verbal evidence. Retries retain the original event and do not send duplicate confirmations. |

The chart shows recipient preferences and current consent. Actual dispatch also depends on appointment settings, active recipient access, tenant settings and transport readiness. The attestation qualifies the person for the disclosed purpose only.

## Validation

| Check | Result |
| --- | --- |
| Focused backend client texting suite | 285 passed |
| SMS and reminder delivery regressions, with SQLite enabled in Node 22.12 | 288 passed |
| Appointment recipient authorization | 3 passed |
| Provider consent and guardian preferences Vue tests | 17 passed |
| Disposable MySQL 9.5 consent integration suite | 19 passed, including provider approval for both numbers, assignment scoping and revocation, later declines, transaction rollback, and retry deduplication |
| Vue compile checks for both modified components and Git whitespace checks | Passed |

The first local MySQL startup under sandboxing crashed. The disposable localhost instance initialized successfully with approved execution. The first SQL pass found that a server-local timestamp could make a later preference look older. The comparison now uses database epoch time and the final test passed. The delivery test fixture was corrected to distinguish email/SMS opt-outs from independent in-app notices.

MySQL 8 deployment validation, the full application build and live carrier delivery were outside this local validation. Carrier responses in local tests were synthetic. This branch adds no migration or configuration. Deploy the backend and frontend together. Existing per-number campaign registration, transport readiness and approved verbal disclosure settings remain dependencies. The coordinator can use a normal signed-in provider account to verify the chart and controlled recipient delivery for the approved release.

Awaiting the separate release chat. Not deployed.
