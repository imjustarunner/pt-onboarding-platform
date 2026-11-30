# Fax review access and ticket sorting

**Awaiting the separate release chat. Not deployed.**

Branch: `codex/fax-access-ticket-sorting-20261130`.
Base: `ca3de5cdbab61370459e0da7010d122e8b2e07ac` (current origin/main when work began).
The final pushed commit is recorded in the chat handoff. Local main and its unrelated edits are preserved.

## Problem and result

The fax intake gate required `readAgencyAccess(...).membership`, which denotes an employment membership. That could reject a platform superadmin with no employment membership, as well as admin/support users with explicit platform tenant grants. The Ticket Desk already displayed fax review for those three roles; the backend gate disagreed with it.

The gate now verifies the current stored user and selected agency are active. A stored superadmin can review the selected active agency without an employment membership or a tenant access-profile row. Other users must have effective admin/support access to that agency, resolved through the existing agency access service. Financial-only grants, unrelated tenants, downgraded roles, providers, school staff, guardians, and inactive accounts/agencies remain denied. No role, membership, grant, session, or audit actor is changed. The same gate protects fax inbox, document download, review, filing and shared referral review callers.

Ticket ordering previously put open tickets and priority ahead of date, with only school ordering exposed in the UI. The sort menu now offers:

- **Newest received** (default): creation date descending, then ticket ID descending.
- **Most recent activity**: latest ticket update or message timestamp, then ticket ID descending.
- **Oldest received**: creation date ascending, then ticket ID ascending.
- **Open and priority first**: existing status/priority behavior, including the existing billing preference.
- **School A→Z / Z→A**: school name, then newest ticket.

The backend applies the chosen order before the 80-ticket UI limit. It accepts only named sort values; invalid input falls back to the previous priority order. Existing callers that omit `sort` retain that order. Tenant, ownership, audience and search restrictions remain in the same query. The displayed row date matches the chosen received/activity ordering. Chronological choices do not float older billing tickets ahead of newer tickets. Sorting survives filter/view changes during the mounted session; a late response from an earlier request cannot overwrite the current sorted queue.

## Validation

**138 tests passed**, with no final failures or test skips:

1. Backend fax suite: **74 passed**.
   `cd backend && SKIP_DB_CONNECT=1 ../frontend/node_modules/.bin/vitest run --config vitest.fax-intake.config.js`
   Includes explicit superadmin/no-membership, admin/support membership and platform/legacy grants, unrelated tenant, effective role downgrade, financial-only grants, inactive identities/tenants, invalid IDs and lookup failure checks, plus existing fax intake/referral/webhook regression coverage.
2. Backend ticket routing: **25 passed**.
   `cd backend && SKIP_DB_CONNECT=1 ../frontend/node_modules/.bin/vitest run --config vitest.ticket-routing.config.js`
   Includes actual controller query generation for each sort before LIMIT, preserved agency filtering, activity including message timestamps, and rejection of raw SQL sort input.
3. Frontend ticket desk: **39 passed**.
   `cd frontend && node_modules/.bin/vitest run --config vitest.fax-access-ticket-sort.config.js`
   Compiles/mounts the changed Vue component and covers all three fax-review roles, date/activity/school sorts, billing ordering, retained tenant/My tickets scope, stale queue responses and existing conversation/send safeguards.
4. Actual backend route/controller module imports passed with `SKIP_DB_CONNECT=1`; syntax and `git diff --check` passed.

The initial frontend run had five navigation-fixture failures because the existing synthetic tickets had no dates and the new deterministic date/ID sort changed their assumed order. The fixtures now include received dates matching the intended navigation sequence; all 39 tests pass. No production record or session was used in testing.

Full application builds, a real MySQL integration run, production data/configuration checks, and signed-in/live fax tests were not run for this narrow change. Dependencies were reused; no installation or large build was performed.

## Release requirements

- No new migration, environment variable, credential, access grant, or backfill is required.
- Integrate this branch with current main, validate the combined result, and deploy the paired backend/frontend through the separate release coordinator. Deploy neither side from this chat.
- Verify with normal signed-in testing that a superadmin can open **Fax intake review** for the selected agency, and scoped admin/support users can open it for their permitted agencies. A superadmin's employment membership is not required. Confirm unrelated/financial-only users cannot retrieve confidential fax documents.
- Verify Newest received and Most recent activity using an older ticket with a newer reply, and confirm tenant, status and My tickets filters still apply. Most recent activity requires the already-existing support ticket message table; no new table/index is introduced.
- The release chat owns production verification. This implementation did not authenticate as any application user, inspect production data, grant access, send messages/faxes, merge to main, or trigger a deployment.

Temporary worktree and dependency links are removed after the pushed commit is retained by its named feature branch. No large task artifact needs to remain.
