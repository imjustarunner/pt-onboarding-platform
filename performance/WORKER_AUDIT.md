# Background Worker Audit & Coordination Architecture

## Summary

Before this audit, `backend/src/server.js` started ~95 recurring `setInterval` / `setTimeout` background loops plus startup schema-check IIFEs unconditionally on every production replica whenever `shouldStartServerBackgroundJobs()` returned `true` (`NODE_ENV=production` with `K_SERVICE`, `K_REVISION`, `APP_BUILD_ID`). Under horizontal scaling (`max-instances > 1`), every web replica independently executed all background polling loops against MySQL, amplifying connection pool pressure, query latency, and duplicate work risk.

## Worker Coordination Design

### 1. Explicit Process Role (`WORKER_ROLE` + `DISABLE_BACKGROUND_WORKERS`)
- Implemented in `backend/src/services/serverBackgroundJobsPolicy.js`:
  - `WORKER_ROLE=all` *(default)*: Serves HTTP traffic and participates in background worker leader election.
  - `WORKER_ROLE=web`: Pure horizontally scalable HTTP/API replica; `shouldStartServerBackgroundJobs()` returns `false`, so zero background intervals or startup worker ticks are registered.
  - `WORKER_ROLE=worker`: Dedicated single-instance worker deployment (`min-instances=1, max-instances=1`), serving background jobs and internal health probes without public web bursts.
  - `DISABLE_BACKGROUND_WORKERS=1|true` (or `PERF_DISABLE_BG_WORKERS=1` in perf isolation mode): Forces `web` role cleanly.

### 2. Multi-Replica MySQL Leader Lease (`worker_leader_leases`)
- Migration: `database/migrations/1946_worker_leader_leases.sql`
- Service: `backend/src/services/workerLeaderLease.service.js`
- Runtime integration: `backend/src/server.js` (`registerManagedBackgroundWorkers`) and `backend/src/bootstrap.js` (`SIGTERM` lease release)
- How it works when `WORKER_ROLE=all` (default) across `N > 1` Cloud Run replicas:
  1. Each replica constructs a unique `ownerId` (`${K_SERVICE}:${K_REVISION}:${pid}:${uuid}`) and runs `createWorkerLeaderCoordinator({ leaseKey: 'global_background_workers', ttlSeconds: 45, renewIntervalMs: 15000 })`.
  2. Only the replica that wins the atomic MySQL lease in `worker_leader_leases` invokes `registerManagedBackgroundWorkers(...)` (`onAcquire`). Non-leader web replicas never create the ~95 worker timers or run startup worker sweeps — they only run a lightweight 15-second lease heartbeat (`SELECT/UPDATE` on 1 primary-key row).
  3. All timers registered inside `registerManagedBackgroundWorkers` use a leader-guarded wrapper that skips execution if `shuttingDown || !leaderActive` (`onLose` / `SIGTERM`).
  4. On graceful shutdown (`SIGTERM` in `bootstrap.js` / `server.js`), the replica clears timers, sets `leaderActive = false`, and deletes its row in `worker_leader_leases` so a standby replica takes over immediately instead of waiting for TTL expiration.
  5. `canRunServerBackgroundTick()` also verifies `isGlobalWorkerLeader()` alongside `shouldStartServerBackgroundJobs()` and revision authority checks.

---

## Inventory of Background Loops in `backend/src`

### A. Standalone / Pre-App & Dial-In Timers
| Domain / Job | Location | Cadence | Existing Guard / Lock |
|---|---|---|---|
| `schoolScheduleTrainingTick` | `server.js:1399` | 30s initial, 5m interval | Moved inside `registerManagedBackgroundWorkers` (leader-coordinated) |
| Meeting dial-in audio chunk flush | `services/meetingDialInTranscription.service.js:149` | Per active WebSocket stream | Stream-scoped; cleared on socket close |
| Startup migrations & schema readiness | `bootstrap.js:36` & `server.js:1430-1741` | Once at startup | `bootstrap.js` tracks `migrations_log`; `server.js` 691–741 checks moved inside leader-only startup |

### B. Hiring, Pre-Hire & Onboarding (`server.js:1748–1975, 2500–2660, 3375–3405`)
| Job | Cadence | Notes |
|---|---|---|
| `prepareApplicants` (`processCandidatePreparation`) | 30s | Hiring candidate prep |
| `processPrehireNotifications` | 60s | Batched prehire email queue |
| `processSchoolStaffAccountAccessEmails` | 10s | Due school staff access emails |
| `processAdminUpdates` | 60s | Due admin update notifications |
| `transitionCampaignTick` | 60s | Uses `canRunServerBackgroundTick()` + busy guard |
| `processPortalOnboarding` | 60m | Uses busy guard |
| `schoolWeekdayFollowupTick` | 60s | School weekday followups |
| `credentialingReminderTick` | 60s | Credentialing reminders |
| `processCredentialNotices` | 60s | Credential status notices |
| `providerStopNoticeTick` | 60s | Provider stop notices |
| `processTrainingNotices` | 60s | Training due/overdue notices |
| `checkOverdueTasks` / reminders (`1871`, `1879`, `1901`) | Periodic | Task reminders & provider update daily reminders |
| `scheduleBrandingTemplates` | 24h | Branding template schedule |
| `referenceReceiptTick` / `scheduleHiringReferenceReminders` | 60s / 60m | Hiring reference receipt & reminders |
| `scheduleUnfinishedEnrollmentReminders` | 60m | Incomplete enrollment reminders |
| `scheduleHiringNotifications` | 60s | Hiring workflow notices |
| `scheduleSchoolOnboardingReminders` | 60m | School onboarding reminders |

### C. Scheduling, Offices, Appointments & Calendar Sync (`server.js:1990–2048, 2875–3182, 3405–3533`)
| Job | Cadence | Notes |
|---|---|---|
| `auricwellReminderTick` | 60s | Auricwell reminders |
| `clinicalMaintenance` | 15s | Clinical schedule maintenance |
| `syncSharedCalendars` / `reconcilePrivateCalendarCopies` | 5m / 60s | Google/shared calendar sync |
| `reconcileTotals` / `reconcileClientFiling` / `flushClinicalFormNotifications` | 60m / 60s / 60s | Scheduling & clinical form batching |
| `meetingReservationTick` / `scheduleJoinReminder` / `summaryTick` / `scheduleMeetingInvitations` | 60s / 60s / 30s / 60s | Team meeting lifecycle |
| `officeEmailTick` / `outreachRejectionTick` / `closeEmptyPastMeetings` | 60s / 60s / 5m | Office booking emails & meeting cleanup |
| `recurringWindowTick` / `ownedOfficeBookingTick` / `appointmentBookingTick` | 5m / 5s / 3s | Protected by `canRunSchedulingMaintenance()` + leader lease |
| `virtualRoomMaintenanceTick` / `guardianCancellationTick` / `recurringCalendarTick` | 60s / 5s / 5m | Protected by `canRunSchedulingMaintenance()` + leader lease |
| `clientTerminationTick` / `providerOffboardingTick` | 60s / 60s | Protected by `canRunClientTerminationMaintenance()` + leader lease |
| `scheduleOfficeScheduleWatchdog` / `scheduleSkillBuildersSessionCloseout` | 24h (midnight) | Daily watchdogs |
| `annualUpdateTick` / `exchangeTick` / `phoneTick` | 15m / 60s / 15s | Annual updates, exchange audit, dial-in phone (`canRunMeetingPhoneMaintenance`) |

### D. Communications, Notifications, Support Tickets & Mobile Push (`server.js:2398–2495, 2640–2870, 2930–2970, 3190–3370, 3535–3580`)
| Job | Cadence | Notes |
|---|---|---|
| `scheduleProgramReminders` / `scheduleCompanyEventReminders` / `scheduleEventCheckinReminders` | 5m / 10m / 5m | Program & company event reminders |
| `scheduleSmsSupportEscalations` / `scheduleRequestedSupportAlerts` / `scheduleSmsAutoReplies` | 10m / 60s / 5m | SMS support workflows |
| `scheduleStaffPollClosures` | 60s | Poll auto-closure |
| `purgeFaxDrafts` / `faxReferralTick` | 60m / 30s | Fax cleanup & referral intake |
| `checkGuardianInvitations` / `scheduleSchoolClientStatusEmails` / `scheduleSchoolWelcomeEmails` | 5m / 60s / 60s | Guardian & school client emails |
| `scheduleSchoolVisitReminders` / `scheduleSchoolClosureNotices` / `scheduleIncompleteOnboardingDigests` | 5m / 5m / 5m | School digests & alerts |
| `scheduleTicketAssignmentEmails` / `scheduleDailyDigest` / `scheduleSupportReplyReview` | 5m / 15m / 60s | Support ticket emails & reply review |
| `reconcileNotifyre` / `arrivalTick` / `scheduleInboxDigest` / `schoolContactAutomationTick` | 15s / 15s / 60s / 60s | Fax reconciliation, lobby arrivals, digests |
| `scheduleClientAssignmentFollowups` / `scheduleCommPolicyTicks` / `schedulePresenceExpiryTick` | 15m / 5m / 5m | Comm policy & presence expiry |
| `scheduleUnifiedOutbound` / outbound queue (`2963`) | Periodic | Scheduled outbound email/SMS |
| `secureSessionCommentTick` / `sessionNotificationTick` / `qaSessionNotificationTick` | 60s / 15s / 60s | Protected by `canRunServerBackgroundTick()` + leader lease |
| `portalActivityWatchTick` / `checkRecordsRequests` / `checkProviderOpenings` / `checkGoalProgress` / `checkProviderWaitlists` / `scheduleSessionDocTasks` | 30s–60m | Clinical & portal activity tasks |
| `scheduleSupervisionSignupAutoCancel` / `syncStaffMailGroup` / `scheduleInboundEmailAgent` | 5m / 60s / 30s | Supervision & inbound email agent |
| `mobilePushTimer` (`mobilePushTick`) | 10s | Mobile push delivery |
| `careInvitationTick` / `guardianPlanDeliveryTick` | 60s / 5m | Care invitations & guardian plans |

### E. Clinical Retention, Payroll, Compliance & Billing (`server.js:2050–2390, 2918–2935, 3415–3490, 3545–3560`)
| Job | Cadence | Notes |
|---|---|---|
| `scheduleClinicalNoteDraftCleanup` / `scheduleSkillBuildersClinicalRetention` / `scheduleClientCompliancePromotion` / `scheduleClientLifecycleCalendar` / `scheduleSmsVoiceRetentionCleanup` / `scheduleAuditColdStorage` | 24h | Retention & compliance sweeps |
| `scheduleProviderNpiFollowups` / `scheduleCredentialWatchdog` / `scheduleBackgroundCheckWatchdog` | 15m / 24h / 24h | Watchdogs (`canRunServerBackgroundTick`) |
| `reconcileSchoolPostingGrants` / `scheduleSchoolGroupContactsSync` / `scheduleAutoEmployeeClockOut` | 15m / 24h / 5m | School & payroll auto clock-out |
| `sendPendingBonusEmails` | 60s | Payroll bonus & time claim emails (`canRunServerBackgroundTick`) |
| `balanceNotificationTimer` / `tickFamilyBilling` / bank feed / eligibility / `runClaimMdDataMonitor` | 5m–15m | Billing & Claim.MD (DB lock / opt-in env flags) |
| `clinicalAudioCleanupTick` / `noteworthyCleanupTick` | 60s / 5m | Cleanup with DB advisory lock |

---

## Recommended Production Deployment Configuration

1. **Multi-replica Cloud Run (Single Service Mode — immediate zero-infra change)**:
   - Keep `WORKER_ROLE=all` (default) on `onboarding-backend` with `min-instances >= 1`, `max-instances=3`–`4`, `concurrency=32`, `DB_CONNECTION_LIMIT=12`–`15` (so max `4 * 12 = 48` main pool connections, well within Cloud SQL limits).
   - `worker_leader_leases` guarantees **at most 1 replica** activates the ~95 worker timers while the remaining web replicas serve HTTP traffic without background worker load.
   - **Important DB sizing pairing**: `communicationReadQuery` bounds heavy 12-CTE `MAX_EXECUTION_TIME(12000)` queries **per process** (`COMM_READ_MAX_ACTIVE=2` default). When scaling to 2–3 replicas against a 2-vCPU Cloud SQL instance, either set `COMM_READ_MAX_ACTIVE=1` per web replica (to cap fleet-wide heavy CTE concurrency at 2–3) or upgrade Cloud SQL to `4–8` vCPUs so `maxActive=2` per replica does not contend on DB CPU (`option-a-scaled-mixed` cut `50`-VU p50 from `3,621ms → 843ms`, while DB tail `commReadSqlMs p95` rose `606ms → 1,613ms` when 3 replicas pushed 6 concurrent heavy CTE queries onto 2 DB vCPUs).

2. **Dedicated Worker Split (Recommended long-term topology)**:
   - Deploy `onboarding-backend` (HTTP) with `WORKER_ROLE=web`, `min-instances=1`, `max-instances=6`, `concurrency=32`, `DB_CONNECTION_LIMIT=12`.
   - Deploy `onboarding-worker` (same container image) with `WORKER_ROLE=worker`, `min-instances=1`, `max-instances=1`, `concurrency=1`, `DB_CONNECTION_LIMIT=8`, `--no-allow-unauthenticated`.
   - Eliminates even the 15s leader heartbeat query on web replicas and isolates heavy background sweeps (calendars, retention, email digests) from interactive user CPU/event-loop latency.
