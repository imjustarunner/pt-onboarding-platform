Combined release: agenda imports, Learning Hub plans/email, provider transfers

Owner standing release authorization is recorded in AGENTS.md. Source branches:
- codex/agenda-import-matching-bulk-review-20261130 @ f742839298def5bd0103e59108bad3503cd9b95e
- codex/nlu-plan-link-and-email-20261130 @ 511ec49f37cd27e288d29ef93dc272794d86df80
- codex/termination-transfer-roster-20261130 @ b5b614a1175f1a6831530f89bdb9d97f7db8c3dd

Required: guarded migration1900 to onboarding_stage on ptonboard-mysql;
retain existing clinical/chat encryption configuration. No key rotation or
application identity creation. Existing historical jobs retain null scope.
There are no chart, appointment, message, note, actor or audit rewrites.

Rollout: test the combined source and exact SQL on MySQL8 before applying1900.
Stage the frontend at zero traffic so the existing paired deployment gate can
verify its build. Promote the backend to100percent. The separate backend drain
job must then succeed, and the frontend independently requires that successful
matching backend workflow plus public readiness, current source/revision, one
100percent backend, no stale tags/pinned workers, and all old ready revisions
explicitly Active=False/Retired for at least60seconds. Preserve old revisions;
do not force-delete infrastructure. The frontend may promote only after this.
The termination tick now checks current production build AND revision ownership
before queue access, and prevents overlapping ticks within an instance.
Cloud control-plane reads use the established operational/CI identities.

Rollback: before new scoped work can exist, a failed candidate keeps previous
traffic. After scope-aware UI is enabled, never restore an old scope-unaware
backend/worker against provider-scoped jobs. Keep the scope-aware backend,
roll back only the frontend if safe, and fix forward. Any backend rollback
requires a separately tested scope-aware worker backport first. Preserve1900,
encrypted workflows, durable jobs, original actors and incident evidence.

Cloud Run traffic changes allow inflight requests to complete. The gate waits
for explicit infrastructure retirement rather than assuming a traffic change
instantly stops old background work:
https://docs.cloud.google.com/run/docs/managing/revisions
https://docs.cloud.google.com/run/docs/rollouts-rollbacks-traffic-migration

Release artifacts and exact CI/migration/deployment receipts are maintained in
artifacts/agenda-learning-transfer-release-20261130 in the coordinator workspace.
Only synthetic fixtures are exercised; the owner performs normal signed-in QA.
