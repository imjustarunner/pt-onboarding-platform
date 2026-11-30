# Kimi support Group and application handoff — November 29, 2026

Awaiting the separate release chat. Not deployed.

Feature branch: `codex/kimi-support-group-routing-20261129`.
Based on `bed355e90754a9dd59a1bed818dc72e5542c4d21` (the earlier Kimi readiness feature).
The release receipt must record the final full feature SHA supplied with this handoff.
Integrate only the changes after that base when the earlier feature is already integrated.

## Workspace operation completed

The owner explicitly requested this Google Group and management arrangement.
At 2026-11-30T01:15:04.475Z (November 29, 6:15 PM America/Denver), automation
created `support@kimicain.com`, Group ID `04f1mdlm2pszmu1`, named
Kimi Cain Life Coaching Support. Readback verified:

- Michael (`michael@plottwistco.com`): OWNER, delivery NONE, following the existing
  application-managed Group ownership policy.
- `ai@plottwistco.com`: MANAGER, delivery ALL_MAIL, for the app's inbound agent.
- Invited members only, no external members, membership visible to managers,
  messages visible to members, external customers allowed to post by email,
  hidden from the global address list, no public message archive.

Actual Directory execution identity: `ai@plottwistco.com`. Identity preflight
verified delegated administrator true, superadministrator false, suspended false.
Michael was the approver and Group owner, not the automation audit actor.
One Group and two member roles were configured and verified; no human application
login, credential, role elevation, or temporary application access was created.
The permanent requested Group roles remain in place. No email was sent.

Sender metadata preflight found 100 Gmail send-as entries, with the Kimi address
unregistered. Preserve all existing aliases. Use the existing Workspace SMTP relay
for the new Group. The first metadata request lacked sufficient read scope (403);
the corrected read-only sender check succeeded. This did not affect Group setup.

## Implemented behavior

- Migration `1896_kimi_support_group_routing.sql` registers the Kimi support sender,
  canonical inbound route, active shared inbox and agency default sender/support
  contact. It requires the exact existing Kimi root (432), owner (532), and active
  membership. Conflicting foreign routes, identities and personal inboxes fail
  closed. It is repeatable and preserves unrelated agency settings.
- Inbound routes gain `target_scope`, default `tenant`. Only the stored, explicitly
  enabled support route can create platform-shared support tickets. Incoming
  headers cannot grant this access. Existing tickets and audit history are not
  reclassified or rewritten.
- One Kimi-owned ticket appears in both Kimi's agency view/count and the platform
  support queue. Current authorized platform support staff can read/reply using
  that ticket's Kimi support sender. No Kimi clinical/client membership or global
  administrator role is granted to PTCo staff by this change.
- The current independent-practice owner can use the support mailbox and reply
  controls. Reply permission derives from active ownership/membership; the user's
  global employee role remains intact. Independent practices resolve as roots for
  the assignee picker. Ownership and platform support access are checked live.
- In-app support notifications include the practice owner and active platform
  support staff only after verifying the stored shared route. Google Group
  membership alone never grants application data access.
- Codex Assistant mail permits a specifically granted, active shared sender on an
  independent coaching/consulting agency, with the existing IAM authorization and
  exact alias grants still required.

## Release requirements

This implementation chat did not change production app/database configuration,
merge/push main, deploy a service, or invoke/cancel deployment workflows.
Workspace Group creation above was the separately requested live operation.

The separate release coordinator should integrate this feature with the earlier
Kimi readiness feature and its migration 1895 guards/checks. Apply migration 1896
before running the new backend: inbound routing reads its new column.
Use the established paired backend/frontend release process in
`ptonboard-dev/us-west3` (`onboarding-backend`, `onboarding-frontend`).

During that release, merge these configuration additions while preserving every
existing domain, Gmail sender exception and Codex alias grant:

1. Append `kimicain.com` to `WORKSPACE_EMAIL_RELAY_DOMAINS` on **both**
   `onboarding-backend` and `workspace-mail-relay`.
   Observed lists on November 29 contained
   `innerstrengthin.com,itsco.health,mh4kidz.org,nextleveluplcc.com,plottwistco.com,auricwell.com,plotlinepo.com`.
   Re-read the current lists before merging; do not replace them with this snapshot.
   Preserve existing domain mode, administrator confirmation, Gmail exceptions,
   IAM-only invocation, TLS and egress configuration. No Gmail alias rotation.
2. Merge `"kimi":["support@kimicain.com"]` into the backend
   `CODEX_ASSISTANT_MAIL_ALIASES` JSON object. Preserve all existing keys/addresses.
   The scoped identity is
   `codex-assistant-mail@ptonboard-dev.iam.gserviceaccount.com`, audience
   `https://plottwisthq.com/api/codex-assistant/mail`. No app JWT is needed.
3. Verify the Workspace relay accepts the new verified domain and its DNS mail
   authentication before declaring delivery ready. The Group exists; live SMTP
   acceptance for this new domain has not been tested here.
4. Use `backend/src/scripts/sendCodexAssistantEmail.mjs` for authorized mail
   preflight and delivery with the **same persistent requestId**. Use agency 432,
   From/Reply-To `support@kimicain.com`, a controlled owner/test recipient and
   non-client test content. Verify the transport receipt, actual From/Reply-To,
   authentication headers and app communication history. Do not blindly retry an
   uncertain delivery or reuse a human application session.
5. Through normal signed-in Kimi and authorized PTCo staff accounts, verify one
   external test email becomes one ticket visible to both; reply from the shared
   sender, verify the external reply joins that thread, then verify an unrelated
   agency user cannot open it. Agent tests must use scoped automation rather than
   borrowing these human sessions. No application access was provisioned here.

## Validation

Final checks: 215 tests passed, no final failures or skips in these executed runs.

- Node mail/inbound/department/Codex/shared-support suites: 60 passed.
- Kimi readiness and owner/access regressions: 76 passed.
- Departmental claim/draft/relay/provisioning regressions: 44 passed.
- Existing conversation authorization regressions: 21 passed.
- Frontend independent ownership and ticket access utilities: 6 passed.
- Disposable local MySQL: 8 passed (parent plus 7 cases), covering repeat migration,
  foreign-route/ownership guards, real SQL visibility, immediate revocation,
  independent owner reply role, notification recipients and exact automation
  alias preflight. Server version 9.5; release should also validate on production's
  MySQL 8. The test requires `KIMI_SUPPORT_TEST_SOCKET` with a dedicated
  `/private/tmp/kimi-support-*.sock`; it skips by default, never uses app DB config.
- Frontend Vite production bundle passed with 8 GiB Node heap; existing warnings
  about large chunks/import splitting remain. `git diff --check` passed.

Earlier new synthetic fixtures failed because the fake sender lacked its active
flag and an auto-increment expectation ignored an upsert's consumed ID. Both
fixtures were corrected; final runs above passed. No implementation failure remains
from those checks.

Not executed here: real email delivery, live inbound ticket ingestion, physical
iPhone testing, signed-in human account testing, production SQL/migrations or
configuration changes, full repository suite, MySQL 8, and the full package build's
public-site post-build scripts (the production Vite bundle was built). The earlier
Kimi feature handoff contains the separate DOB/enrollment validation.

The implementation checkout, generated bundle, disposable database, dependency
symlinks and task scripts are temporary and should be removed after the feature
commit is retained by the named local and remote branch. Preserve other checkouts,
dirty main files and user artifacts.
