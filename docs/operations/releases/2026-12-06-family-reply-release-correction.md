# Family reply release correction

The independent release investigation reproduced both reported defects against
the serving integrated source `6fc12662fdf0e1126af1ff6b553368962b036d1e`.
Both block readiness of the new family-notification reply path. The affected pair
was backend `onboarding-backend-codex6fc12662fdf0` and frontend
`onboarding-frontend-g47672751073a1`, in `ptonboard-dev/us-west3`.

## Findings and regression provenance

1. A real MySQL fixture with two cancellation notices for one synthetic child
   confirmed the newer referenced receipt, rather than the direct parent's
   receipt. The selected provider could also come from the wrong appointment.
   A direct reply to ordinary correspondence incorrectly confirmed an older
   cancellation appearing only in References. The router combined both headers
   into an SQL IN clause and chose the newest database row. Message-ID ordering
   in the shared header utility was not the cause.
2. A freshly persisted, authenticated and exactly filed reply had
   `is_unknown_sender=1`. The real assigned-provider conversation list excluded
   it from normal and unread views. An explicit background-worker tick restored
   visibility in the synthetic database. The configured worker interval is five
   minutes and its rotating batch is 50; live delay was not measured and neither
   scheduling nor backlog provides a guaranteed five-minute delivery bound.

The family router was introduced in `5f2d99774` and is absent from the prior
verified release `27f06c83a3d62237a0bdf9cb5b642c284029271a`. Persistence's default
unknown flag, normal inbox filtering, and sender reclassification were unchanged
between that baseline and serving 6fc1266. These are regressions in integration
of the new family-reply path, rather than a newly introduced global inbox filter.

A further targeted MySQL case showed that fixing selection alone was insufficient:
persistence could still join a referenced sibling's existing conversation.
The exact verified parent must govern conversation lookup as well.

## Narrow correction

- A present In-Reply-To must contain exactly one Message-ID. It alone establishes
  notification context. An ordinary direct parent never falls back to an older
  referenced notification. Duplicate or ambiguous notification evidence is refused.
- Without In-Reply-To, one unique referenced notification may establish filing,
  but never direct cancellation receipt confirmation. Ambiguous mail remains on
  the ordinary inbound processing path for review.
- The router supplies its verified parent to persistence. Only that parent's
  existing conversation can be reused. Original headers are retained verbatim;
  all other persistence callers keep their existing threading behavior.
- After authentication, current recipient/chart relationship checks, and exact
  chart filing succeed, the router clears the unknown flag for that conversation,
  agency, and Messages inbox. Duplicate delivery retries repeat this projection.
  Ordinary inbox authorization, spam, private-mailbox and provider filters remain.

Only two production service files change. There are no schema, configuration,
scanner, frontend behavior, campaign or consent changes.

## Validation and production follow-through

- Preserved unchanged-source regression reports: 20 passed, 14 failed, no skips
  after correcting a missing migration-1925 index in the disposable fixture.
  The first fixture attempt is retained separately; its setup failure is not
  represented as an application failure.
- A first correction's threading regression report is preserved: 35 passed,
  one failed, no skips; that failure drove the verified-parent persistence fix.
- Final focused regression and privacy compatibility suite: 59 passed,
  zero failed or skipped, including seven actual MySQL cases.
- Broader family compatibility before the threading follow-up: 1,005 passed,
  zero failed, 11 inherited environment-gated cases. Final combined hosted gates
  and paired packaging remain required and are recorded in the coordinator receipt.
- The regression and existing privacy suites are included in the combined
  school/family CI configuration; native tests require explicit isolated sockets.

Standing release authorization covers the narrow corrective paired deployment.
Expedited correction preserves the other four validated handoffs. A global
mail pause or rollback would unnecessarily remove or interrupt those functions.
Keep all original CI outcomes, messages, receipt evidence and audit history.
Do not replay inbound mail, clear historical receipt acknowledgments, refile
production conversations, or send test messages without the applicable scoped
application workflow. No production application records were inspected or
modified during this investigation; actual affected message counts are unknown.

Final release receipt and immutable evidence reside under
`artifacts/family-reply-release-verification-20261206/`. The prior four-handoff
receipt receives an append-only findings and release addendum. Normal signed-in
provider verification and real family delivery remain distinct from synthetic
regression and public production readiness checks.
