# Release handoff: transition scheduling access, HCBS, earlier visits, and school setup

Source branch: `codex/transition-staff-service-booking-20261130`.
Base: `7695935420a0fa8a07a23bb63cb7ee509f1a30b5` (`origin/main` when this task began). The base already includes `c2b504a3a63cd0406895aeb73542a4be2726b8b6`, the previous standing-place/four-week import fix; do not apply it twice.

Implementation/test/push handoff only. The separate release coordinator owns integration, main, and production deployment. No production records, permissions, appointments, messages, or credentials were read or changed by this chat. Tests used synthetic users and a disposable local database. Git changes are authored as Codex; authenticated application actors are preserved by the implementation.

## What was wrong

The reported `SERVICE_CODE_NOT_ALLOWED` is emitted by `validateSchedulingSelection` in `schedulingTaxonomy.service.js`. `createAppointment` supplied the selected provider to that check, not the staff scheduler’s clinical credential. `readStaffCareEligibility` read `users.credential` and `user_agencies.agency_role` (falling back to the global role). It did **not** read pay category, pay level, or session-volume tier. A generic agency role could hide a global intern/intern_plus classification, and the lower-level provider credential gate blocked administrative entry of an existing EHR schedule even for a superadmin.

Separately, the importer rejected any occurrence whose start had already passed, required a separately saved school transition date, and blocked missing school weekdays/affiliations. The parent displayed failures above a long import table. Exact duplicate saved appointments and duplicate pasted rows could also block recovery.

No live provider configuration was inspected; these are verified code paths and synthetic reproductions, not a claim about which specific live field was saved incorrectly.

## Resulting behavior

- Care classification uses the shared HCBS classifier. A global `intern` or `intern_plus` remains **HCBS Category 2** when the agency access role is generic, including when the credential text is BA. HCBS Categories 2/3 map to the existing intern/prelicensed/licensed service-eligibility band. Pay Category 1 for interns, pay level, and volume tiers are unchanged. Explicit care roles, active memberships, and Sees clients remain required. Outside administrative imports, a denial identifies the selected provider’s HCBS/care classification or service assignment.
- Admin/superadmin aliases and staff with an existing, active, practice-scoped transition-import grant can use the schedule importer. No user role is rewritten. Delegates remain limited to their practice, and ordinary provider planning remains limited to their own schedule. A scoped transition grant can prepare an ITSCO schedule before personal account activation without enabling provider self-scheduling.
- A server-only async context binds administrative scheduling to the authenticated actor, agency, provider, selected tenant service, and service code. It covers canonical and owned-office booking. It permits entering the configured active staff-bookable individual service despite an incomplete provider credential-code setup. Agency-disabled services, provider/service/client assignment checks, service-code duration rules, testing-role restrictions, conflicts, and clinical/billing authorization remain in force. HTTP body flags cannot create this context. It is cleared after the operation; grant loss is rejected before the next booking.
- The staff EHR import accepts earlier visits, including this morning and earlier selected weeks. Provider day planning remains future-only. Imported visits do not attest attendance, sign notes, submit claims, or backdate audit events. Normal past-appointment notification/meeting handling remains in effect.
- Preview remains read-only. For an authorized import it describes missing school setup instead of blocking. The selected school must belong to the practice, and the client must be active in the authorized provider caseload. After confirmation, the school-link transaction reuses existing provider/day assignments, establishes or moves the transition effective date **earlier only** as needed, adds missing client school affiliation, and adds missing provider school weekdays and school-portal day records. Primary-column-only school affiliations are materialized in the actual affiliation table too.
- During canonical booking, the trusted async context permits only the exact reviewed client/provider/school/location placement pending that link transaction. Normal booking callers still require an existing school affiliation. The import writes the standing client/provider/day placement and append-only setup history under the real authenticated actor. Existing other-day assignments, affiliations, old planning times, notes, and appointments are retained. This implements the owner’s request to **add** the new day/school; it does not remove a different standing day automatically.
- Newly discovered provider school days start with zero advertised openings until capacity is reviewed; actual clients are still assigned and counted. The school UI labels an occupied zero-total day as “capacity needs review.” Existing Monday assignments and their configured capacities are reused, not duplicated. Cancellation keeps the standing place.
- Exact duplicate pasted visits are skipped automatically. Already scheduled visits with matching agency, provider, client, time, service, location, and setting are reused. Multiple exact saved matches do not cause another visit to be created; existing duplicate records are left untouched. Differing details or incomplete unrelated calendar recovery still require review. Existing scheduling/client locks and durable source fingerprints remain in place.
- Import feedback appears beside the scheduling action and receives focus/scroll. A partial result shows the confirmed saved IDs/count and already scheduled visits skipped. Confirmed earlier batches survive a later network error; an unconfirmed final request is explicitly labeled unconfirmed. Rechecking/retrying the same agenda reconciles saved visits before creating the remaining ones.

## Validation

From backend:

```sh
../frontend/node_modules/.bin/vitest run --config vitest.transition-scheduling-access.config.js
../frontend/node_modules/.bin/vitest run --config vitest.clinical-scheduling-readiness.config.js
SCHOOL_TRANSITION_TEST_MYSQL_PORT=33924 ../frontend/node_modules/.bin/vitest run --config vitest.school-transition.config.js
```

From frontend:

```sh
node_modules/.bin/vitest run --config vitest.auricwell-transition.config.js
```

- Access/HCBS/eligibility: **93 passed**.
- Agenda/clinical scheduling: **161 passed; 40 skipped** in separate opt-in database suites.
- School backend: **92 passed**, including **20 native MySQL tests** on a task-owned local instance. These native tests were not skipped.
- EHR transition UI: **119 passed**.
- Changed JS syntax checks, mounted Vue component compilation, and `git diff --check` passed. No dependency installation or production build/deployment.

Tests cover admin aliases; scoped delegate access, agency denial and unchanged actor; ordinary provider/body-flag denial; context isolation; configured-service/disabled-service/duration/testing restrictions; HCBS intern vs pay category; exact provisional school placement; earlier same-morning and past-week visits; duplicate paste and saved-duplicate retry; partial save then retry; confirmed-batch retention after transport failure; and feedback visibility.

Native tests cover an existing Monday assignment with no transition date; a legacy primary-school-only chart; a new weekday and missing client school affiliation; retaining the original day; transition-date movement earlier; actual appointment time and capacity preservation; idempotent retries; append-only attribution; and rejection of another practice’s school. Existing conflict, signed-note, closure, concurrent slot-identity and rollback checks remain passing.

## Release and signed-in verification

No new migrations, environment variables, jobs, or mass live repair. Existing migration **1786** (transition/link tables and safety trigger), **238** (school-day/slot tables), **713** (per-day provider assignments), and the current membership/service-enrollment schema must be present. Release backend and frontend together through the coordinator’s established process.

1. Refresh EHR Transition and recheck the same agenda; old preview tokens require a fresh preview. **Keep already scheduled visits.**
2. As the owner and an authorized transition delegate, import a provider’s configured psychotherapy service. Verify the actual staff actor remains the creator and no role/provider self-scheduling flag changes.
3. Verify the provider’s HCBS category and intern classification through the normal signed-in profile. Test an earlier 8:05 AM visit and an earlier selected week, preserving local date/time. Confirm attendance, signatures and claim submission remain ordinary separate workflows.
4. Review and confirm a school row with an existing Monday assignment but missing transition date. Verify the assignment/capacity is reused and the date is established automatically. Test a genuinely new weekday and a legacy/missing client affiliation; verify the school portal’s day roster, standing place, actual time and audit history. Reconcile capacity separately for a new zero-capacity day.
5. Recheck/retry an agenda with already booked visits and a duplicate pasted row. Confirm new vs skipped counts and no extra appointments. Test a partial or interrupted request and verify feedback is visible at the action, with confirmed IDs and any unconfirmed outcome stated plainly.

Normal paired code rollback is sufficient. Preserve legitimate imported appointments, added affiliations/day assignments, transition dates and audit events; rollback must not delete them. Some earlier appointments may have been created before a later facet/setup failure, so follow the receipt and same-agenda recovery path rather than deleting/recreating. The temporary worktree, stopped fixture database and reproducible logs are removed after remote commit verification; shared dependencies and unrelated work are preserved.
