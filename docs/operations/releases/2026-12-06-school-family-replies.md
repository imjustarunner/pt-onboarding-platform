# School-session and family-reply release handoff — December 6, 2026

**Awaiting the separate release chat. Not deployed.**

Feature branch: `codex/school-family-replies-20261206`.
Base: `27f06c83a3d62237a0bdf9cb5b642c284029271a`.
Implementation commits: `5f2d9977472970e3aa66623814d69400d0fba72e` and `ed2452b900b1b1ead81e33a9013e9f2e19ab645f`.
Use the final full branch-tip SHA from the chat receipt, which also includes this handoff.

The original dirty main checkout and unrelated work were preserved. No production data, application credentials, cloud configuration, real email/text, main branch, deployment workflow or deployed service was changed. All synthetic database validation used a network-disabled temporary local MySQL server. Git commits identify Codex, not a human application actor.

## Changes

- Standard nonbilling clinical/learning family portal and appointment emails use the agency Messages Reply-To address regardless of legacy SSO versus portal login. Reviewed day-cancellation notices also reply to Messages. Existing QA agency sender isolation remains in place; billing-specific routing is retained.
- Authenticated replies to recorded sent Message-IDs are persisted in the agency Messages inbox, linked to the exact client and assigned current appointment/primary provider. Recipient identity, current client relationship, active provider membership/account, agency and thread scope are checked. Ambiguous sibling/agency chains and unauthenticated senders do not gain chart associations. Attachments are retained through the existing persistence pipeline. Retry projection is idempotent.
- A substantive authenticated reply acknowledges only its exact cancellation receipt, stopping its receipt followups. Automated, empty quoted-only and unrelated messages do not acknowledge it. This does not interpret arbitrary free text as permission to cancel other sessions.
- School email cancellation uses a signed session-specific landing page with Sick today, Absent from school, Family conflict and Other reason buttons; only Other has optional text. GET does not mutate appointments. POST records the actual cancellation before suppressing reminders or declaring the session declined. Failures no longer leave a scheduled session falsely reported as declined. School portal cancellation uses the same reason choices and omits fee acceptance.
- Actual school service setting, rather than school enrollment alone, selects the no-fee school attendance policy. School late cancellations within 24 hours and finalized no-shows count per child/school year, for all payer types. The established school-year rollover is reused. Warnings occur at two; three calls for human care-team review. No automatic waitlist/status change, fee or package credit forfeiture. Staff-recorded cancellations and delayed no-show finalization use the same policy; provider-caused cancellations are excluded. Existing settled financial evidence is held for review, not silently refunded or rewritten.
- Separate durable provider notices include child, school, local time, cancellation actor/reason and school attendance count, with an authenticated exact-session My Schedule link. Staff copies never receive guardian cancel/setup/opt-out capabilities. Uncertain deliveries are held for review instead of automatically resent. Existing worker production/lock gates remain in force.
- Family school booking/reminder/cancellation emails identify the child, school and provider, retain AuricWell/agency/SchoolCareBridge branding, and provide a sign-in/setup route. Custom school timing is honored instead of being overwritten by the default morning schedule. One- and three-minute reminders are valid; zero-minute rules remain invalid.
- Guardian session cards identify the child, school, provider and session. Persistent school branding follows the selected authorized child. Actual scheduled school visits supply read-only provider assignment context where a migrated chart lacks a legacy day row. The school page displays only the provider's published photo, credential/title, biography and public profile link. The care-team card no longer depends on having an existing message conversation. This adds no messaging or record permissions.
- The earlier-booking-review banner expands correctly and identifies its stored client/request context. The existing explicit service-code/duration correction is retained; codes are not silently changed.

## Exact coordinated handoffs and overlap findings

The owner supplied four commit references on three other branches. All three branch tips were verified on origin; main was still the stated base at that check.

| Branch | Exact tip to integrate |
| --- | --- |
| `codex/nlu-parent-retest-20261206` | `ddbf9fc06542fd5a31cb346df14fa2df681beead` |
| `codex/staff-support-meetings-20261206` | `f84de88206af93b16fa92b33f94e3630ccf1eec9` |
| `codex/client-chart-care-workflow-20261206` | `dcd73df86d53e48701f67f48f4f3f9d1c9e2d20a` |

`61342bb8a5c58ee7a9c16e612ebdcb427e8608e1` is an ancestor of the supplied staff tip; do not apply it again as an independent feature.

A local merge simulation of those exact tips plus this feature found one real content conflict in `backend/src/services/sessionNotification.service.js`. Preserve BOTH exceptions to the school morning-window conversion:

```js
if (serviceSetting.isSchool && row.rule_key !== 'virtual_link'
    && !String(row.rule_key || '').startsWith('guardian_override:')
    && !String(row.rule_key || '').startsWith('appointment_custom:')) {
```

Choosing either side alone loses one reminder fix. Both cases were exercised in the combined regression fixture, including reminders after the morning window. Other overlapping guardian appointment/editor changes merged and passed the combined frontend suites.

After integration, apply the adjacent `2026-12-06-school-family-integration-fixtures.patch`: the staff reminder test must reject offset 0, not newly permitted offset 1. This file does not exist on the standalone base, so its test-only update is supplied as an integration patch. The robust RSVP-query assertion is already included on this feature branch.

The final combined source and fixture adjustments are retained locally at tag `codex/validated-school-family-handoffs-20261206`, commit `48ef99b6a3194f1d49ba1d93404cd1f964dd7c49`. It is a local validation checkpoint, not the feature deliverable or a deployed/release branch. The coordinator must integrate the pushed feature tips through the normal release process. No other glaring issue was observed in this scope; local tests are not proof of live readiness.

## Validation

All final reported suites passed with zero failures. Counts overlap between configs; do not sum them as unique tests.

| Source/configuration | Result |
| --- | --- |
| Standalone feature backend, `vitest.school-family-replies.config.js` | 980 passed, 11 skipped; 79 files passed, 2 skipped |
| Standalone feature frontend, same named config | 44 passed, 8 files |
| Combined feature backend | 985 passed, 11 skipped; 79 files passed, 2 skipped |
| Combined school/family frontend | 47 passed, 8 files |
| Combined staff backend | 591 passed, 15 skipped; 46 files passed, 3 skipped |
| Combined client-chart backend | 346 passed, 14 skipped; 25 files passed, 2 skipped |
| Combined NLU enrollment backend | 110 passed, 6 files |
| Combined staff frontend | 100 passed, 16 files |
| Combined client-chart frontend | 160 passed, 27 files |
| Combined NLU parent frontend | 375 passed, 31 files; rerun after final care-team display changes |
| Combined production Vite application build | Passed, final build 1m11s with Node heap 8192 MiB |
| Backend syntax / whitespace | 48 changed backend JS files passed `node --check`; `git diff --check` passed |

Real isolated SQL cases applied migration 1938 and verified concurrent attendance deduplication, two/three-event warnings, inbound persistence, exact sibling chart filing, provider ownership, receipt acknowledgment and retry deduplication. No production database or application sign-in was used.

The 11 standalone skips are nine optional recipient-recovery MySQL cases, one separate guardian end-services MySQL case, and one signed-out browser case, whose opt-in fixture settings were absent. The separate `appointmentReplyTextPreferences.mysql.test.js` uses node:test and is explicitly excluded from this Vitest config, not represented as passing. Other handoff suites retain their own optional database/browser skips. The retained staff/NLU handoffs remain authoritative for their separately run checks. No original client-chart handoff was found; the companion `2026-12-06-client-chart-care-workflow.md` reconstructs its scope and distinguishes verified combined validation from earlier unpinned logs.

Intermediate failures: stale fixtures/mocks, sparse-checkout static asset resolution, and an accidentally incorrect test runner path were corrected before the final passing runs. Local socket access initially failed under the sandbox, then passed with scoped local-fixture execution. The final build initially exhausted the default Node heap; the same final source passed with `NODE_OPTIONS=--max-old-space-size=8192`. Existing mixed static/dynamic import and large-chunk warnings remain nonfatal. Auxiliary static-site closeBundle builds and public-file copying were excluded from this application build. A temporary public asset overlay supplied tracked assets absent from the sparse checkout; it was removed afterward.

## Release requirements and limits

1. Integrate the four feature branches once, using the latest staff tip. Resolve the reminder condition as above and apply the integration test patch. Rerun relevant combined checks against the actual release commit.
2. Apply `database/migrations/1938_school_session_attendance.sql` before updated backend workers run. It creates `school_session_attendance_events` and `school_session_provider_notices`, with no historical backfill. Retain attendance/delivery audit records on rollback. Follow the other handoffs' migrations too: staff 1936 and 1937, client-note 1936, and clinical migration 048. The two 1936 files have distinct full filenames; do not deduplicate by numeric prefix.
3. Verify each relevant agency's existing Messages sender identity, active communication inbox and Gmail inbound route. The Reply-To mailbox must accept inbound mail and be scanned by the existing inbound agent. Keep QA/testing identities and delivery gates. This task made no production configuration changes and requires no new environment variable or standalone worker. Existing encryption and notification transport configuration remain necessary.
4. The separate release chat owns the paired backend/frontend release to the established `ptonboard-dev/us-west3` services, `onboarding-backend` and `onboarding-frontend`, and live readiness verification. This chat has not triggered any deployment.
5. Use the normal signed-in owner/authorized test workflow to verify migrated SSO family replies, exact client/provider inbox filing, no more receipt followups after a real reply, school cancellation/fees/counts, no-account setup, provider copies and one/three-minute reminders. No real email/SMS or signed-in end-to-end testing was performed here.
6. Already malformed/half-canceled historical records, legacy unidentified mail, settled fees and stale delivery rows were not automatically changed. Review any needed production correction through an explicitly authorized audited workflow. The new school attendance ledger starts with events recorded after release; no retroactive attendance penalties are generated.
7. ZIP item 16 remains live-context verification: generic-login tenant selection, SCHOOLCAREBRIDGE_SCOPE 403 calls and the idle 423 lock. The ZIP contains no screenshots of those items. Permissions/session security were not relaxed or guessed. Source checks and local tests do not confirm the intended sandbox tenant/lock configuration. The rest of the ZIP changes are covered above; secure message/history behavior was outside its requested change scope.

Temporary build/dependency overlays, local database and checkout are task-owned and should be removed after the pushed branch/tag retain all valuable work. The final chat receipt records push and cleanup status.
