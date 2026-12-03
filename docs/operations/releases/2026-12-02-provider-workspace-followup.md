# Provider Note Workspace, chart and Conversa follow-up

Branch `codex/provider-workspace-followup-20261202`. Base `4ea47b742bd3d68446e00bf575e81d3dfa204775` from `origin/main`. The implementation handoff supplies the exact pushed commit.

The Note Workspace now shows the treatment plan requirement above the editor for linked progress notes. If the provider has no eligible default for the visit, **Plan used for this note** lets them choose an eligible approved plan from the same chart, even when only one is available. The selected plan supplies the objectives and travels with the draft, generation, and signing. The provider's default assignment stays in place for other visits. The selected plan must meet the same workspace, client, approval, date, and renewal checks as an automatic plan. When there is no eligible plan, the user can create, continue, or reload the plan. Required supervisor review is surfaced as a separate blocker. Goal and objective acknowledgement controls are visible during guided plan review.

Changing a note's duration across service-code ranges offers an inline **Use [code] for [duration] minutes** action. A clinician's selection applies the code without a second confirmation dialog. Existing appointment linkage, stale change checks, qualification and billing policy validation remain in effect. Documented treatment time is saved before updating an actual encounter. Crisis justification and the payer's two-unit eligibility check still appear when applicable.

Charts opened from My Clients honor the roster's label setting for authorized viewers. Current-year clinical charts with a school affiliation use the new-intake status calculation. Booking can select a saved school location when the existing options and service allow it, including a school-affiliated clinical chart. Provider scheduling and school eligibility rules still apply. The redundant Schools & Programs strip was removed from My Dashboard. The top portal links and Schools & Programs tab remain available.

Chart Communications and quick actions offer **Email guardian**, including recipients on file who lack portal care access. The action opens an ordinary Conversa draft with the chosen recipient and chart filing selection. A guardian on the intake can be offered when there is no linked account for that address. Revoked links and self contacts are excluded. Conversa can find linked guardians by the child's name, including first and last names separated by a middle name. Filing checkboxes sit next to each child's name.

School Care Bridge comments are labeled as school coordination. An active counseling assignment is recognized for an already authorized provider on the school comments route. School membership, client affiliation, and staff ROI checks continue to apply. The chart explains when no eligible text recipient is available.

Validation on synthetic data

- 180 affected frontend tests across 10 files passed. The Note Workspace suite checks preflight, a single approved fallback plan, retained authored text, and the one-action duration and service change. Chart Communications tests cover guardian email without portal access.
- 88 backend tests across eight files passed, including native MySQL service-change and messaging access cases, selected-plan eligibility and expiry, and assigned versus unassigned school comment posting.
- 163 booking tests across four files passed. The full Vite production bundle also passed across all five entry points with the existing chunk size and compiler warnings.
- No final failures or skips. Early test iterations exposed assertions for the retired modal, a test fixture without an actual session, and a public asset omitted by the sparse checkout. Tests were corrected and rerun with the tracked assets.

Production account, signing, email delivery, and full static-site packaging were not exercised. No production data, application identities, messages, or deployments were used. The latest reported case still needs normal authorized verification after release.

Release the backend and frontend together through the separate release chat. No new migrations, configuration, dependencies, or backfill are required. Refresh the workspace before reopening an encounter. Reopen a progress note with no assigned default and test choosing an approved same-chart plan. Verify a direct service choice, guardian draft filing, and an assigned provider's school comments.

Awaiting the separate release chat. Not deployed.
