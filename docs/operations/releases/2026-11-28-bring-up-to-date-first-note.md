# Bring Up to Date intake and first-session plan review

## Release target

- Feature branch `codex/bring-up-to-date-first-note-20261128`
- Base `cc58006e84485a9c76f3534cbd7098553216a608`
- Integrate through the separate release chat and release backend and frontend together.
- No new migration or data backfill. This uses the existing imported records, encrypted plan working copies, and agency feature settings. The base already includes the clinical objective-date and imported-frequency migrations.
- The implementation has local test coverage. Production verification belongs to the release chat.

## Provider experience

- Bring Up to Date intakes count as on file as soon as they have been imported. This includes older imports through the client creation workflow. The chart retains the original nonbillable imported entry and its signature status.
- Opening a writable progress note for a client with a pending imported treatment plan opens the plan first. The review uses the latest imported draft for that client and agency, unless a newer plan already has provider approval.
- Step 1 shows one goal or objective at a time. Existing 1–10 values are retained. Other objectives receive suggested wording with definitions for 1 and 10. The provider sets the baseline and target and accepts each item. Step 2 is the final review and signature.
- Draft progress uses the existing encrypted chart draft. A provider signature returns to the same encounter. Agency supervision rules still apply where required.
- To add the walkthrough, open **Manage Organizations → select the agency → Features → Treatment plan renewal**. Paste the HTTPS link in **Bring Up to Date treatment plan video**, then save. The video appears during the imported-plan review. YouTube and direct video files can play in the editor. Other links open in a new tab.

## Validation

- Backend chart import and setup tests passed, 403 cases across 39 files. Node 22 required `NODE_OPTIONS=--experimental-sqlite` for two SQLite suites.
- The focused backend walkthrough URL and objective rewrite tests passed, two cases.
- Frontend Note Workspace, chart import, and plan lifecycle suites passed, 439, 265, and 23 cases respectively. The final video change was retested in all 23 plan lifecycle cases and all 94 Note Workspace smoke cases.
- The new cases verify existing intake recognition, preservation of baseline and target values, clinician-entered scores for a proposed rewrite, progression to signing, and return to the same encounter.
- Local validation used synthetic fixtures and SQLite schema tests. Live browser and MySQL signing checks remain with the release.

## Post-release verification

1. Open a synthetic client with an imported intake and a pending imported plan from the provider’s scheduled progress note. Check that the guided review opens before the composer and that the intake shows on file.
2. Review an objective with an existing baseline and target. Verify both values carry over. On an unscaled objective, accept the proposed wording, confirm both anchors, and enter the baseline and target.
3. Save progress and reopen the same session. Verify that accepted items and scores persist. Sign through the provider’s normal workflow and confirm that the same session note opens.
4. Check an already approved plan and a chart without an imported plan. Both should follow their regular note workflow. Verify supervisor review using a synthetic provider who requires it.
5. Set a synthetic walkthrough link as an agency admin. Verify that it appears in the guided review for that agency and that another agency’s setting remains independent.
