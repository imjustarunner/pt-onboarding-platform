# Outlign workspace release handoff — 2026-11-28

Status: **Awaiting the separate release chat. Not deployed.**

Branch: `codex/outlign-workspace-20261128`
Base: `acada9f7ba381cf349ccb6d32e118fcea92c5eed`
The final branch commit SHA is supplied in the chat handoff. Pin that SHA when integrating.

## Implemented

- Rebrand the existing task hub as Outlign by PlotTwistCo using the supplied SVG icon. The dashboard Outlign menu links to the workspace and Today's Focus. Existing checklist and clinical Note Workspace access remain available; existing `/tasks` URLs remain valid.
- Add a local agency selector for task assignments, projects and focus. Refresh teammates and project choices when agency changes, scope counts consistently, and ignore stale task/count/project/teammate responses. Personal work without an agency remains available.
- Replace the project creation and editing forms in both entry points with a larger, responsive builder. Search teammates, shared lists and work; show selected people/lists/tasks immediately in a live preview. List owner, task count and member count appear in the row and hover text, helping distinguish similarly named lists. The dialog contains keyboard focus and supports Escape and focus restoration.
- Replace the nonexistent `/agencies/:id/users` picker request with an authenticated agency-scoped options endpoint returning active employee names, titles and roles. It does not expose account credentials or grant new management roles.
- Save project metadata, membership additions/removals, list attachments and selected work in one transaction. Reject unauthorized, cross-agency or concurrently moved selections. Preserve creator membership and existing member roles. Record task attachment changes in the existing task audit log with the actual runtime actor. Directly attached tasks are visible even when they also belong to a list.
- Add persistent, per-user/per-agency/per-local-day focus references to existing tasks. Users can add/remove tasks, open the original record and start the existing 25-minute focus experience using a private schedule block. A failed task attachment retries the same block. No duplicate task records are created. The dashboard digest prioritizes explicit selections; Done now completes a custom task instead of deleting it. Snoozing does not count as task completion.
- Add Project sessions with in-person and optional video modes. Authorized editors can start a session; project viewers can join. The host's project tab is shared, attendees follow by default and can browse independently, and project data refreshes while meeting. Video uses the existing Vonage service and video-room component, starts with microphone and camera off, and stays beside the project. Only the host can end the session or change its shared view. Media access uses the actual signed-in participant; tokens are returned with `Cache-Control: no-store`. Sessions expire after eight hours.
- Tighten the existing project APIs so management in a different agency is not blanket project administration. Existing attach-list and add-member APIs reject cross-agency selections. Reload the project when navigating between project IDs.

## Validation

- Frontend: **25 tests passed in 7 files**, using `cd frontend && ./node_modules/.bin/vitest run --config vitest.outlign.config.js`.
- Backend: **21 tests passed in 2 files**, using `cd backend && ../frontend/node_modules/.bin/vitest run --config vitest.outlign.config.js`. Database and media-provider calls are mocked. Coverage includes scoped reads, denied access, atomic commit/rollback, concurrent work moves, reference-only focus changes, project role boundaries, and session host controls.
- Full production build: `cd frontend && NODE_OPTIONS=--max-old-space-size=8192 npm run build`. The default-heap attempt failed with Node heap exhaustion (exit 134); the larger-heap retry passed. The final build after the last route/theme adjustments also passed (exit 0; application build 1m 5s). Existing chunk-size and static/dynamic import warnings remain.
- Real Chrome, synthetic fixture only: desktop 1440px, mobile 390px, dark surface tokens, searches, selections, live preview, checkbox width, keyboard containment, project save and in-person session start/join passed with no page errors. See `browser-checks.json` and the three screenshots in this directory. Initial preview-harness setup/cache failures were corrected before the passing checks. The preview did not sign in to the application or contact production.
- An initial keyboard-containment test failure was corrected; final suites have no failures or skips. `git diff --check` and JavaScript syntax checks passed.
- **Not performed:** SQL migration/integration execution (the local Docker daemon was unavailable); live Vonage camera/audio or multi-device media tests; authenticated staging/production testing; combined-branch release validation. No database or production writes occurred.

## Release requirements and limits

1. Integrate this feature branch through the separate release chat. The original main checkout contains unrelated uncommitted changes, including task/list controllers and the task hub. Those changes were preserved and were not copied into this branch. Resolve overlapping edits during integration and rerun the relevant combined tests.
2. Apply `database/migrations/1889_task_workspace_focus_and_sessions.sql` through the normal migration process before exposing the new endpoints/UI. It creates `task_focus_items` and `task_project_sessions`; it does not delete or rewrite existing task records. Check migration-number collisions against concurrently integrated branches. The release coordinator renumbered the original 1843 migration to 1889 because main already contains other 1843 migrations. Only this feature commit was integrated; unrelated work on the original branch's baseline was excluded.
3. Release the backend and frontend together. No new environment variables, credentials, identity provisioning or dependency installation are required. Video relies on the existing Vonage configuration; unconfigured environments can use in-person sessions. No deployment workflow was manually triggered or changed.
4. The release chat should test migration replay on its supported MySQL version, a normal multi-agency employee, an editor/viewer pair, failed project saves, focus completion, two-browser follow/unfollow and project refresh, media join/end, and legacy clinical/checklist navigation.
5. Shared session navigation is tab synchronization with three-second session polling and approximately fifteen-second project refresh. It does not synchronize scrolling, cursors or a selected task-detail dialog. These sessions do not create calendar invitations, send notifications, track compensated attendance, transcribe or record video. The existing scheduled meeting system remains separate.
6. The attached development plan was treated as a proposed product roadmap and branding reference. This branch implements the task/focus/project repair and Project session request. It does not implement the entire roadmap's AI planning, product entitlements, ecosystem rollout, or Stickies settings redesign. Existing Stickies and clinical queues were not replaced.

Only the feature branch is authorized for push. Integration, main, deployment and live readiness remain with the separate release chat.
