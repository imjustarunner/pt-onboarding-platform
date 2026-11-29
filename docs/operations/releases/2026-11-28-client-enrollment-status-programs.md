# Client enrollment statuses and program removal

## Release

- Branch `codex/client-enrollment-status-programs-20261128`.
- Base `b380efaf8`. The base contains the prior intake-on-file and first-note treatment plan changes from `29406340641a08f8f8bb7048480540f7a5068652`.
- Integrate and deploy the backend and frontend together through the separate release chat.
- No new schema migration. Existing service enrollment, clinical/session linkage, agency status catalog, and program affiliation migrations are dependencies.
- This implementation used synthetic local records. Production deployment, live record corrections, and verification belong to the release chat.

## Intake recognition

Earlier successful Bring Up to Date intakes count as on file through the prior release. Both `client_records_import` and `client_creation_record_import` are recognized on reads. Failed imports need a successful retry. Providers retain the imported source and review the treatment plan through the first-note flow.

## Status progression

| Action or evidence | Office care | School care |
|---|---|---|
| Enrollment received | Received | Received |
| Provider assigned | Ready to Schedule | In Process until intake preparation is complete |
| School intake preparation complete | — | Needs Day Assignment, then Ready to Schedule when a weekday is assigned |
| Appointment booked | Scheduled | Scheduled |
| Completed care | Current | Being Seen for the current school year |
| Bring Up to Date completed for an existing active client | Current | Being Seen |

The manual status editor offers the appropriate choices and explains the selected stage. School return confirmations and day-assignment choices stay in the school workflow. Normal provider-assignment, appointment-context, appointment-change, and clinical-signature writes reconcile status from the stored facts. Office-only appointment completion also counts as completed care. School clinical evidence is restricted to the current school-year date range.

Waitlist, pending-correction, closure, and explicit school-return decisions stay held for their established review. A completed client stays current when a later appointment is canceled. Canceling an unstarted client's only future appointment returns the enrollment to Ready to Schedule if a provider remains assigned.

## New Enrollments

The unassigned queue checks active service-level providers and uses the legacy provider or roster only when the service history has not replaced it. A service-assigned client with an empty legacy `provider_id` leaves the unassigned queue. Pending-acceptance entries are checked against the current assignment.

Enrollment source describes how the request arrived. Care setting follows the current organization link and service type. Both school packet upload sources share one filter choice.

After deployment, an authorized staff member can open New Enrollments and select **Update statuses from current records**. This explicitly reconciles existing early-stage records in batches of 100 within the selected agencies. Each change has a status-history entry and each batch is audited. It creates missing standard catalog entries and preserves deliberately disabled choices. The response reports changed records and missing active catalog choices. A stopped batch can be retried.

## Removing a program

Both the full Assignments panel and Bring Up to Date assignments expose Remove program for primary and secondary program links. A confirmation explains that the agency service and provider are retained.

Removal deactivates the affiliation and its program roster rows. An active agency service retains its ID and provider, with its context moved to the agency. A duplicate neutral service is handled by retaining both IDs in the two supported agency-level contexts. If both contexts are already occupied, removal rolls back and asks staff to review those duplicates. The client receives another linked organization or the agency as its primary organization. Historical entries remain available.

This action removes the organization affiliation. Individual event/class registrations use their existing registration workflows.

## Validation

- Focused backend and real MySQL checks passed, 92 cases across eight files, including six MySQL cases. They cover assignment → booked intake → signed care, stale enrollment removal, cancellation, primary-program removal, duplicate service contexts, missing catalog creation, disabled choices, and concurrent retries.
- Backend scheduling regressions passed, 1,748 cases across 162 files. Existing environment-gated tests accounted for 109 skipped cases.
- Final backend chart-import and enrollment regressions passed, 434 cases across 42 files, including all six disposable MySQL cases.
- Frontend client-assignment regressions passed, 185 cases across 24 files.
- Focused enrollment presentation and queue tests passed, 19 cases across three files.
- The wider frontend client-workspace run passed 67 cases and failed four unchanged OfficeClients.workspace cases. Their mount fails because ClientFollowUpTask calls Pinia without an active store. The fixture, OfficeClientsView, and ClientFollowUpTask match the base revision. That harness issue is outside this change.
- The disposable MySQL test server used networking disabled and a task-specific socket. Production records were not used.

## Live verification and follow-through

1. Use the existing release process and verify the base schema is ready. The program-history panel uses the existing registration audience and retirement-history schema from migration 1865.
2. Under the intended agency, verify a client with a service-level provider is absent from Awaiting assignment. Compare the current profile assignment.
3. Run Update statuses from current records as authorized staff and retain its counts and audit receipt. Review disabled catalog exceptions.
4. Test a synthetic office enrollment through assignment, intake booking, and a normal provider signature. Verify the header, roster, and queue agree.
5. Test a synthetic school client through intake preparation, weekday assignment, booking, and current-year care. Verify school-only manual choices are absent from the office client's editor.
6. Remove a primary synthetic program from Assignments. Verify the provider, service ID, and appointments remain linked and the program affiliation becomes historical.
7. For the specific live program link reported in chat, have authorized staff review the client and use Remove program after release. Retain that normal action's receipt.
