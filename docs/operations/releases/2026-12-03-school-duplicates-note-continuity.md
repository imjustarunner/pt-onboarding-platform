# School duplicates and Note Workspace continuity

Feature branch `codex/school-duplicates-note-continuity-20261203` from `65cecf70873c89a17e0775c2487b6cf5bf668ca8`. The implementation handoff identifies the exact pushed commit.

## School records

Possible duplicates includes unresolved inactive school charts. Review uses active school affiliations, normalized initials and verified birth dates. Same-school records with the same first and last names, the same birth date and an omitted middle name can also be compared. A reviewer verifies the source records before a school merge. Conflicting birth dates require correction in the charts.

After a merge, **Open combined chart** opens the keeper. Original charts and audit history are available under a collapsed disclosure. The merge service and Restore action recognize original charts already retained by a merge. A school pair can be merged directly from an inactive status. Established care assignments, service days, and status come from the older school chart. If that chart is inactive and the other chart has ongoing care, the combined chart retains the ongoing care status. Two inactive charts can be combined without reactivation.

School-year dispositions are reconciled by year inside the same transaction as the merge. Spring and fall decisions use the older care chart when it contains the decision, and the fall clearance travels with its decision. The combined chart receives years from either chart. Original source rows and encrypted evidence of superseded keeper rows remain available for audit. Existing checks for protected appointments, signed clinical evidence and guardian permissions still apply.

The roster's day editor displays existing assigned days even when a provider's capacity entry is missing. It also shows days already on the school schedule. Opening the editor leaves assignments, appointments and slots as they are.

## Clinical documentation

**My Schedule** opens the organization-scoped schedule from Note Workspace. Providers can choose an eligible approved treatment plan from the chart. When the agency allows an exception, they can acknowledge a missing, expired, or unapproved plan and document the visit. Signing records the acknowledgment with the actual signer, time, encounter date and reason. Plan approval and the note's own supervision requirements still apply.

The new **Require an eligible approved treatment plan for progress notes** setting is in agency treatment-plan renewal settings. ITSCO, NLU and The Inner Strength Institute default to acknowledgment. Other agencies default to requiring an eligible approved plan. An explicit agency setting takes precedence. The existing agency feature-flags JSON stores the setting.

Booking shows a nonblocking reminder for a selected clinical client with no plan on file. Imported intake and plan review open through a visible action. Signing the plan returns to the original note, including when further supervisor review is pending. The imported plan updater, full-plan rewrite, and goal revision disclosure are more visible. Administrators can open **Bring up to date** at the bottom of editable charts, and recovery imports preserve the current enrollment status.

## Validation

- Backend regression passed 2,179 tests, including 60 school merge and enrollment tests against local MySQL. A further 145 tests in 17 suites were skipped by their integration fixture gates. These cover separate hiring, clinical merge, appointment and school portal fixtures.
- Frontend regression passed 1,223 tests, including Note Workspace, mobile clinical documentation, Client Management and booking. The Vite production build passed across five entry points with existing bundle and compiler warnings. Static website packaging was outside this build.
- The native Node suites passed all 72 tests. Changed backend JavaScript parsed successfully and the staged diff passed whitespace validation.
- The final runs had zero failures. Earlier runs exposed stale note-reset code, missing test fixtures, and local SQLite and MySQL setup issues. The stale code and fixtures were corrected and validation was rerun on the completed feature. Testing used synthetic records. Production and signed-in browser verification were reserved for release.

## Release requirements

Release the backend and frontend together. The feature uses the existing school-year dispositions table, chart history, agency feature flags and chart-import encryption configuration. It requires no new migration, environment variable, dependency, or production backfill.

Verify the policy for each of the three agencies after release. With approved test accounts, compare an unresolved inactive school pair, check the keeper and a year with overlapping dispositions, then open an actual test encounter with supervisor plan approval pending. Confirm that the acknowledgment permits signing and that the note follows its own supervision policy.

Awaiting the separate release chat. Not deployed.
