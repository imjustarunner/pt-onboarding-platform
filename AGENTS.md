# Identity and production access

- Never impersonate a person or operate as an application superadministrator to
  perform agent work, including when the person is the requesting user.
- Never mint or forge application JWTs, session cookies, or authentication proofs
  using production signing secrets. Never copy a browser session or obtain a
  password, reset link, or invitation to bypass normal authentication.
- Never set an audit actor to a human user ID for work performed by an agent.
  Do not disguise automation as user activity. Use an explicitly authorized,
  scoped automation identity whose audit records identify the automation, or stop
  the dependent operation and explain the missing access path.
- Google Cloud operational work may use the user's established, authorized cloud
  login with its actual IAM attribution. Cloud access does not authorize assuming
  an application identity, elevating roles, or issuing application credentials.
- Inspect only the cloud configuration fields needed for the task. Exclude secret
  values from output, files, chat, and logs. Prefer Secret Manager references.
- Preserve original audit events and incident evidence. Correct attribution with
  an explicit, append-only incident annotation; never rewrite history to suggest
  that a different human performed the operation.

## Investigation and implementation requests

- Requests to research, investigate, diagnose, or look into an application problem
  authorize reproducing the issue, implementing the necessary fix, and completing
  relevant testing when the intended behavior is clear. Continue from findings to
  a concrete fix without another permission round unless the user asks for a
  read-only investigation.
- Preserve unrelated work, use a dedicated feature branch, and commit and push the
  completed fix for the separate release chat. Include findings, changes, exact
  commit, validation results (including failures and skips), and release needs.
- Ask a focused clarification when the expected behavior or scope is ambiguous;
  continue useful investigation and implementation that do not depend on the answer.
- This implementation authorization does not authorize production data changes,
  application impersonation, messages to others, merging or pushing to main, or
  deployment actions. The identity, audit, storage, messaging, and separate release
  coordinator requirements in this file continue to apply. State any production
  record correction needed in the handoff for an explicitly authorized workflow.

## Standing release coordinator authorization

- Owner instruction recorded November 29, 2026: the owner-designated release
  coordinator has standing permission to choose the least risky release approach
  most likely to produce a healthy outcome for feature handoffs the owner supplies.
  Release authority belongs to that designated coordinator. Implementation chats
  implement, test, and push feature branches only.
- A feature handoff supplied to the designated coordinator is a release request
  under this standing authorization. The coordinator decides whether to combine
  or separate releases and in what order. Do not ask the owner to choose routine
  release options or repeat approval for work within this scope.
- This covers integrating the handed-off branches, necessary release-blocker and
  CI fixes, validation, recording source and release branch names and exact
  commits, promotion to main, migrations stated in the handoffs, and the required
  paired frontend/backend deployments through the established release process.
  Use the existing authorized Cloud/CI identities and the handoffs' release
  targets; the current shared production target is ptonboard-dev/us-west3,
  onboarding-backend and onboarding-frontend.
- Complete monitoring, production verification, routine retries, rollback to the
  previous verified release when needed for a healthy outcome, cleanup, and the
  release receipt without another approval round. Report plainly what is live,
  what was verified, and what still needs the owner's normal signed-in testing.
- This standing authorization persists across release handoffs until the owner
  revokes or narrows it. Identity, audit attribution, application/data access,
  messaging, secret handling, and storage requirements still apply.

## Owner-approved production actions

- Use the standing release authorization above for covered releases; record its
  scope and the actual source/release branches, commits, environment and identities
  in the receipt. For production work outside that standing scope, ask once in
  chat for permission to perform the specific request. Describe the environment,
  tenant, identity, and allowed reads and writes in plain language. Reuse an
  existing approval for that scope. A per-request approval ends when that request
  is complete; the standing release authorization remains in effect.
- Use the owner's cloud login only for operations it already authorizes. For
  application and data actions, put the automation identity in the actor field
  and record the owner separately as the approver. Temporary automation access
  must be scoped to the approved operation and retired when it is complete.
- Approval covers the stated scope, including routine verification and safe
  retries. Release sequencing, integration, and necessary release/CI fixes are
  covered by the standing release authorization. Get a new approval for work
  outside the applicable scope, such as expanding a read into an unrelated write,
  accessing another tenant's application data, or using a different identity.
  If a step requires the owner's personal application access, the owner
  completes that step through normal sign-in and provides its receipt.
- Return a receipt with the approved scope, actual execution identity, time,
  record counts, audit or request references, verification result, and access
  retirement status. Keep secrets and client-identifying details out of receipts
  shared in chat.

## Sending and releasing work

- An explicit request to send an email or text authorizes delivery for that
  request using the approved audience, content, and sender. A request to draft
  or preview waits for a send instruction. Use the authorized connector or
  scoped assistant identity and approved From and Reply-To addresses. For
  supported agency email aliases, use the Codex Assistant mail preflight and
  send workflow with the same request ID through delivery and verification.
- An explicit request to finish or close a ticket or workflow covers its
  requested state change and verification through an authorized scoped tool.
  Ask once if it is unclear whether closeout includes notifying someone, or
  changing the record for everyone in a shared workspace.
- An explicit request to commit, push, or release covers the named target and
  routine follow-through through the repository's release process. Honor any
  instruction that reserves deployment for a separate chat.
- Ask one focused question if the intended send, recipient, sender, or release
  target is ambiguous. After approval, handle in-scope checks, retries,
  monitoring, and closeout without asking again. Provide a receipt with the
  sender or release target, time, delivery or deployment reference, and outcome.

# Development storage

- Inspect in place for read-only tasks; use git show for other revisions. Reuse a
  suitable clean, inactive checkout where safe. Preserve isolation from concurrent
  tasks and unrelated changes. Create an extra worktree only when needed.
- Before creating a worktree or large build, check free space and existing
  worktrees. A full checkout is about 1.6 GiB and a frontend build about 700 MiB.
  Use sparse checkout for narrow tasks where complete validation remains possible.
  Do not duplicate dependencies, repository copies, or build folders without a need.
- Complete required validation, then stop rebuilding unless code or results change.
  frontend/package.json runs a build in postinstall; inspect its result before
  repeating the same build.
- Track temporary paths created by the task. Remove reproducible build artifacts
  after use when no active process, deployment, preview, or deliverable needs them.
- At task completion, remove its temporary worktree only if no process is using it,
  all commits are retained by named branches or tags, and no valuable staged,
  unstaged, untracked, or ignored files remain. Keep unfinished work and user
  artifacts. Use ordinary git worktree remove; never force cleanup.
- Limit tool output to relevant results. Do not dump binary/base64 data, entire
  large files or databases, or huge command logs into conversations.
- Preserve chat history, editor databases, recovery snapshots, and personal files.
  Do not add automatic deletion of those without the user's explicit direction.
- End storage-heavy tasks by checking free space and explaining any large
  temporary folder that must remain. Do not silently accumulate abandoned task
  directories.
