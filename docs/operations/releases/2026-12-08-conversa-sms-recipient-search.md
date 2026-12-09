# Provider SMS reply and recipient search

**Production Delivery Owner handoff.** Feature branch `codex/conversa-sms-reply-directory-20261208`, application `30b2acea827a16a244c7c3722ac2e755212619f1`, parent `2e0db5d6b6c4dea51a33a7763d6084311f6ae588`. The coordinator’s current production checkpoint and published main matched the parent at intake. The timestamp of a displayed message cannot establish which build rendered a screenshot.

## Finding disposition

- **Observed in the staff report.** An incoming SMS is visible. The eligibility response blocks a reply because the thread number cannot be verified for the linked client. A separate outgoing notice carries a failed-delivery label. The New SMS screenshot shows an empty query and a continuation button.
- **Source-confirmed.** Inbound identification can match several phone fields. Replies use the exact historical peer and sending line and recheck current recipient eligibility. A new conversation additionally requires consent to initiate provider texting. Visibility of incoming correspondence does not establish any of those outbound facts.
- **Reproduced and corrected.** The shared directory paginated 25 matching client records before checking the provider’s caseload. An exact synthetic MySQL regression returned zero instead of two eligible results behind 26 other clients. The corrected query selects active care assignments before pagination, including secondary providers. It uses the legacy provider only when there is no current assignment. Each candidate still passes the existing authorization, family identity, sender-line and consent checks. Authorized agency-wide staff retain their existing scope. Each search is still bounded to one candidate page.
- **Staff guidance.** A blocked reply now directs staff to verify the family contact and texting permissions in the chart. The New SMS picker distinguishes permission to initiate a new conversation. An unrelated chart phone is never substituted for the peer on the inbound thread.
- **Unverified for the individual family.** Only an authorized check of the internal conversation and its chart can establish the exact cause. Use the existing approved support path to compare tenant, provider assignment, exact thread peer and sending line, active guardian link, any duplicate contact, messaging permissions, and line-specific care-text consent or opt-out. Handle carrier delivery of the separate outbound notice independently. The test and branch contain synthetic data only.

## Verification

Node 22.16.0 with disposable MySQL 8.0.44. The first native run experienced local Docker connection timeouts. The isolated pre-fix rerun reached the assertion and returned an empty list for a provider with two eligible recipients. The full native suite subsequently passed.

| Suite | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Native SMS directory, actual client schema and eligibility fixtures | 9 | 0 | 0 |
| Recipient browsing and mobile routes | 39 | 0 | 0 |
| Provider relay, notice, inbound and carrier-boundary regressions | 266 | 0 | 0 |
| Mounted Vue SMS composer | 5 | 0 | 0 |

The native tests cover the directory query and current access guard with controlled caregiver and consent dependencies. Separate send-path tests assert that the unverified thread reaches neither outbound logging nor carrier submission. The mounted component keeps Send disabled on an empty search. The signed-in staff account, historical delivery outcome and individual chart were outside this synthetic verification.

## Release

No migration, feature flag, consent update or historical data repair. The Production Delivery Owner owns promotion. Rollback can restore the prior application. No production text, replay, chart edit, or transport submission was performed. The broader email assignment and full-screen report concerns separate workflows.
