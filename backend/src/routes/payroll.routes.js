import { getMyBonusNotices } from '../controllers/payroll.controller.js';
import { savePayrollDraftDecisions } from '../controllers/payroll.controller.js';
import { getPayrollCorrectionReview, postPayrollCorrectionReview, postPayrollCorrectionAddition, savePayrollCorrectionResolution, listPayrollCorrectionResolutions } from '../controllers/payroll.controller.js';
import { getPayrollEventTravelReport, reviewPayrollEventTravelReport } from '../controllers/payroll.controller.js';
import { getMyFfsExcessOptions } from '../controllers/ffsExcessTime.controller.js';
import { getTimeClaimMeetingAttendance } from '../controllers/payroll.controller.js';
import { createPayrollExternalMeeting } from '../controllers/payrollRequestedActions.controller.js';
import { listRecurringPayments, saveRecurringPayment, stopRecurringPayment } from '../controllers/payroll.controller.js';
import express from 'express';
import submitOnBehalfRoutes from './submitOnBehalf.routes.js';
import { authenticate } from '../middleware/auth.middleware.js';
import {
  listCompensationLevels,
  saveCompensationLevels,
  getUserCompensationLevel,
  assignUserCompensationLevel,
  removeUserCompensationLevel
} from '../controllers/payrollCompensationLevel.controller.js';
import {
  listPaySystemRates,
  savePaySystemRates,
  transitionToPaySystem,
  getPaySystemStatus,
  updateUserPaySystemFlags,
  getMyPaySystemRates,
  estimatePaySystem,
  estimatePaySystemScenario,
  listPaySystemAssignments,
  savePaySystemPending,
  clearPaySystemPending,
  goPaySystem
} from '../controllers/payrollPaySystem.controller.js';
import {
  createPayrollPeriod,
  listPayrollPeriods,
  getUnpaidDraftsReport,
  getPayrollPeriod,
  getAuricwellServiceReport,
  reviewAuricwellSessions,
  getPayrollActualHoursReview,
  savePayrollActualHoursReview,
  getPayrollPeriodRawAudit,
  getPayrollPeriodRunsSideBySide,
  listPayrollPeriodImports,
  deletePayrollImport,
  replacePayrollImport,
  patchPayrollImportRow,
  downloadPayrollRawCsv,
  downloadPayrollExportCsv,
  getPayrollStaging,
  listPayrollPeriodRuns,
  snapshotPayrollPeriodRun,
  snapshotPayrollPeriodRunFromFile,
  previewPayrollCarryover,
  applyPayrollCarryover,
  patchPayrollStaging,
  putPayrollStagePriorUnpaid,
  submitPayrollPeriod,
  runPayrollPeriod,
  postPayrollPeriod,
  getPayrollReportEmailStatus,
  sendPayrollReportEmail,
  unpostPayrollPeriod,
  previewPostPayrollPeriod,
  restagePayrollPeriod,
  deletePayrollPeriod,
  resetPayrollPeriod,
  getPayrollAdjustmentsForUser,
  upsertPayrollAdjustmentsForUser,
  getPayrollReportLateNotesTotals,
  listMyPayroll,
  getMyDashboardSummary,
  getSuperviseeDashboardSummary,
  getMyCurrentTier,
  getUserCurrentTier,
  getMyCompensation,
  getPayrollRateCard,
  upsertPayrollRateCard,
  listServiceCodeRules,
  upsertServiceCodeRule,
  deleteServiceCodeRule,
  listExcessCompensationRules,
  listMyExcessCompensationRules,
  upsertExcessCompensationRule,
  deleteExcessCompensationRule,
  listPayrollRateTemplates,
  getPayrollRateTemplate,
  createPayrollRateTemplateFromUser,
  renamePayrollRateTemplate,
  deletePayrollRateTemplate,
  applyPayrollRateTemplateToUser,
  importPayrollAuto,
  batchCatchUp,
  detectPayrollAuto,
  importPayrollCsv,
  toolComparePayrollFiles,
  toolPreviewPayrollFileStaging,
  listPayrollAgencyUsers,
  upsertRate,
  listRatesForUser,
  deleteRateForUser,
  listUserRateSheetVisibility,
  upsertUserRateSheetVisibility,
  listUserPayroll,
  requestAdpExport,
  ensureFuturePayrollPeriods,
  getAgencyMileageRates,
  getMyAgencyMileageRates,
  upsertAgencyMileageRates,
  createMyMileageClaim,
  listMyMileageClaims,
  deleteMyMileageClaim,
  createUserMileageClaim,
  listMileageClaims,
  getMileageAnnualSummary,
  patchMileageClaim
  ,createMyMedcancelClaim
  ,createUserMedcancelClaim
  ,listMyMedcancelClaims
  ,deleteMyMedcancelClaim
  ,listMedcancelClaims
  ,patchMedcancelClaim
  ,getMedcancelPolicy
  ,putMedcancelPolicy
  ,getHolidayPayPolicy
  ,putHolidayPayPolicy
  ,getPercentagePayPolicy
  ,putPercentagePayPolicy
  ,getMyMedcancelPolicy
  ,listAgencyHolidays
  ,listMyAgencyHolidays
  ,createAgencyHoliday
  ,deleteAgencyHoliday
  ,getSupervisionPolicy
  ,putSupervisionPolicy
  ,listSupervisionAccountsForAgency
  ,listAgencySupervisionSheetAccounts
  ,bulkUpdateAgencySupervisionAccounts
  ,importSupervisionCsv
  ,createMyReimbursementClaim
  ,createUserReimbursementClaim
  ,listMyReimbursementClaims
  ,updateMyReimbursementClaim
  ,deleteMyReimbursementClaim
  ,listReimbursementClaims
  ,patchReimbursementClaim
  ,createMyCompanyCardExpense
  ,createUserCompanyCardExpense
  ,listMyCompanyCardExpenses
  ,updateMyCompanyCardExpense
  ,deleteMyCompanyCardExpense
  ,listCompanyCardExpenses
  ,patchCompanyCardExpense
  ,listExpenses
  ,downloadExpensesCsv
  ,uploadExpenseReceiptToDrive
  ,createMyTimeClaim
  ,createUserTimeClaim
  ,listMyTimeClaims
  ,deleteMyTimeClaim
  ,updateMyTimeClaim
  ,listTimeClaims
  ,patchTimeClaim
  ,getTimeClaim
  ,batchPayrollClaims
  ,listEventTimeSubmissions
  ,patchEventTimeSubmission
  ,listMyEventTime
  ,patchMyEventTime
  ,listHolidayBonusClaims
  ,patchHolidayBonusClaim
  ,createOfficeLocationForPayroll
  ,updateOfficeLocationForPayroll
  ,listMyAssignedSchoolsForPayroll
  ,listUserAssignedSchoolsForPayroll
  ,getPayrollOtherRateTitles
  ,putPayrollOtherRateTitlesForAgency
  ,putPayrollOtherRateTitlesForUser
  ,getPayrollEventTypeRateMaps
  ,putPayrollEventTypeRateMaps
  ,getUserTimeCategories
  ,upsertUserTimeCategory
  ,deleteUserTimeCategory
  ,getMyTimeCategories
  ,listPayrollManualPayLines
  ,createPayrollManualPayLine
  ,createPayrollManualBulk
  ,updatePayrollManualPayLine
  ,deletePayrollManualPayLine
  ,listMeetingAttendance
  ,syncMeetingAttendance
  ,listAgencySchoolsForPayroll
  ,listOfficeLocationsForPayroll
  ,listMyAssignedOfficesForPayroll
  ,listUserAssignedOfficesForPayroll
  ,updateMyHomeAddress
  ,getMyHomeAddress
  ,getUserHomeAddress
  ,updateUserHomeAddress
  ,updateOrganizationAddressForPayroll
  ,updateOfficeLocationAddressForPayroll
  ,getPtoPolicy
  ,putPtoPolicy
  ,getUserPtoAccount
  ,upsertUserPtoAccount
  ,listAgencyPtoAccounts
  ,bulkUpdateAgencyPtoAccounts
  ,listPayrollTodoTemplates
  ,createPayrollTodoTemplate
  ,patchPayrollTodoTemplate
  ,deletePayrollTodoTemplate
  ,listPayrollPeriodTodos
  ,createPayrollPeriodTodo
  ,patchPayrollPeriodTodo
  ,deletePayrollPeriodTodo
  ,getPayrollWizardProgress
  ,putPayrollWizardProgress
  ,getPayrollComplianceDigest
  ,postPayrollCompliancePreview
  ,postPayrollComplianceSend
  ,postPayrollComplianceSendAll
  ,putPayrollComplianceSessionMute
  ,postPayrollComplianceUnlockCheck
  ,getAgencyPayrollScheduleSettings
  ,putAgencyPayrollScheduleSettings
  ,cleanupFuturePayrollPeriods
  ,listPayrollImportRowNotes
  ,createPayrollImportRowNote
  ,applyPayrollRawAuditActions
  ,getPayrollReportSessionsUnits
  ,getPayrollReportProviderPaySummary
  ,getPayrollReportAdjustmentsBreakdown
  ,getPayrollReportCredits
  ,getPayrollReportSupervisionConflicts
  ,putPayrollSupervisionConflictResolution
  ,getPayrollReportHolidayHours
  ,listUserSalaryPositions
  ,upsertUserSalaryPosition
  ,deleteUserSalaryPosition
  ,switchUserHourlyDualRateContract
  ,getSchoolSupportAccrualReview
  ,getMyPtoBalances
  ,getUserPtoBalances
  ,createMyPtoRequest
  ,createUserPtoRequest
  ,listMyPtoRequests
  ,deleteMyPtoRequest
  ,listPtoRequests
  ,patchPtoRequest
  ,getPendingSubmissionsSummary
} from '../controllers/payroll.controller.js';
import {
  listMyIndirectServiceTypes,
  listIndirectServiceTypes,
  createIndirectServiceType,
  updateIndirectServiceType,
  deleteIndirectServiceType,
  getUserLogTimeDuties,
  putUserLogTimeDuties,
  getUsersAssignedToType,
  assignUserToServiceType,
  unassignUserFromServiceType,
  bulkAssignServiceType,
  getMyIndirectTimeSession,
  clockInIndirectTime,
  breakIndirectTime,
  clockOutIndirectTime,
  adjustIndirectTimeClockOut
} from '../controllers/indirectTime.controller.js';

const router = express.Router();

router.use(authenticate);
router.use('/submit-for', submitOnBehalfRoutes);
router.get('/event-travel-reports/:id', getPayrollEventTravelReport);
router.put('/event-travel-reports/:id/review', reviewPayrollEventTravelReport);

// Pay periods
router.post('/periods', createPayrollPeriod);
router.post('/periods/ensure-future', ensureFuturePayrollPeriods);
router.get('/periods', listPayrollPeriods);
router.get('/periods/unpaid-drafts-report', getUnpaidDraftsReport);
router.get('/periods/:id', getPayrollPeriod);
router.get('/periods/:id/school-support-review', getSchoolSupportAccrualReview);
router.get('/periods/:id/actual-hours/:userId', getPayrollActualHoursReview);
router.put('/periods/:id/actual-hours/:userId', savePayrollActualHoursReview);
router.get('/periods/:id/raw-audit', getPayrollPeriodRawAudit);
router.get('/periods/:id/runs-side-by-side', getPayrollPeriodRunsSideBySide);
router.get('/periods/:id/imports', listPayrollPeriodImports);
router.delete('/periods/:periodId/imports/:importId', deletePayrollImport);
router.post('/periods/:periodId/imports/:importId/replace', ...replacePayrollImport);
router.post('/periods/:id/draft-decisions', authenticate, savePayrollDraftDecisions);
router.patch('/import-rows/:rowId', patchPayrollImportRow);
router.get('/import-rows/:rowId/audit-notes', listPayrollImportRowNotes);
router.post('/import-rows/:rowId/audit-notes', createPayrollImportRowNote);
router.get('/periods/:id/reports/sessions-units', getPayrollReportSessionsUnits);
router.get('/periods/:id/reports/late-notes', getPayrollReportLateNotesTotals);
router.get('/periods/:id/reports/provider-pay-summary', getPayrollReportProviderPaySummary);
router.get('/periods/:id/reports/adjustments-breakdown', getPayrollReportAdjustmentsBreakdown);
router.get('/periods/:id/reports/credits', getPayrollReportCredits);
router.get('/periods/:id/reports/supervision-conflicts', getPayrollReportSupervisionConflicts);
router.put('/periods/:id/supervision-conflicts/resolution', putPayrollSupervisionConflictResolution);
router.get('/periods/:id/reports/holiday-hours', getPayrollReportHolidayHours);
router.get('/periods/:id/raw.csv', downloadPayrollRawCsv);
router.get('/periods/:id/export.csv', downloadPayrollExportCsv);
router.get('/periods/:id/auricwell-service-report', authenticate, getAuricwellServiceReport);
router.get('/periods/:id/auricwell-sessions', authenticate, reviewAuricwellSessions);
router.post('/periods/:id/auricwell-sessions', authenticate, reviewAuricwellSessions);
router.get('/periods/:id/staging', getPayrollStaging);
router.get('/periods/:id/runs', listPayrollPeriodRuns);
router.post('/periods/:id/runs/snapshot', snapshotPayrollPeriodRun);
router.post('/periods/:id/runs/snapshot-from-file', snapshotPayrollPeriodRunFromFile);
router.get('/periods/:id/carryover/preview', previewPayrollCarryover);
router.post('/periods/:id/carryover/apply', applyPayrollCarryover);
router.get('/periods/:id/correction-review', getPayrollCorrectionReview);
router.get('/periods/:id/correction-resolutions', listPayrollCorrectionResolutions);
router.post('/periods/:id/correction-review/resolve', savePayrollCorrectionResolution);
router.post('/periods/:id/correction-review/reduction', postPayrollCorrectionReview);
router.post('/periods/:id/correction-review/additional-pay', postPayrollCorrectionAddition);
router.post('/periods/:id/raw-audit-actions/apply', applyPayrollRawAuditActions);
router.patch('/periods/:id/staging', patchPayrollStaging);
router.put('/periods/:id/prior-unpaid', putPayrollStagePriorUnpaid);
router.post('/periods/:id/submit', submitPayrollPeriod);
router.post('/periods/:id/run', runPayrollPeriod);
router.post('/periods/:id/post', postPayrollPeriod);
router.get('/periods/:id/report-email', getPayrollReportEmailStatus);
router.post('/periods/:id/report-email', sendPayrollReportEmail);
router.post('/periods/:id/unpost', unpostPayrollPeriod);
router.get('/periods/:id/post/preview', previewPostPayrollPeriod);
router.post('/periods/:id/restage', restagePayrollPeriod);
router.post('/periods/:id/reset', resetPayrollPeriod);
router.delete('/periods/:id', deletePayrollPeriod);
router.get('/periods/:id/adjustments', getPayrollAdjustmentsForUser);
router.put('/periods/:id/adjustments/:userId', upsertPayrollAdjustmentsForUser);

// Rates
router.post('/rates', upsertRate);
router.get('/rates', listRatesForUser);
router.delete('/rates', deleteRateForUser);
router.get('/rate-sheet-visibility', listUserRateSheetVisibility);
router.put('/rate-sheet-visibility', upsertUserRateSheetVisibility);
router.get('/rate-cards', getPayrollRateCard);
router.post('/rate-cards', upsertPayrollRateCard);
router.get('/service-code-rules', listServiceCodeRules);
router.post('/service-code-rules', upsertServiceCodeRule);
router.delete('/service-code-rules', deleteServiceCodeRule);
router.delete('/service-code-rules/:serviceCode', deleteServiceCodeRule);
router.get('/excess-compensation-rules', listExcessCompensationRules);
router.get('/me/excess-compensation-rules', listMyExcessCompensationRules);
router.get('/me/ffs-excess-options', getMyFfsExcessOptions);
router.post('/excess-compensation-rules', upsertExcessCompensationRule);
router.delete('/excess-compensation-rules', deleteExcessCompensationRule);
router.get('/mileage-rates', getAgencyMileageRates);
router.get('/me/mileage-rates', getMyAgencyMileageRates);
router.put('/mileage-rates', upsertAgencyMileageRates);
router.post('/me/mileage-claims', createMyMileageClaim);
router.post('/users/:userId/mileage-claims', createUserMileageClaim);
router.get('/me/mileage-claims', listMyMileageClaims);
router.delete('/me/mileage-claims/:id', deleteMyMileageClaim);
router.post('/me/medcancel-claims', createMyMedcancelClaim);
router.post('/users/:userId/medcancel-claims', createUserMedcancelClaim);
router.get('/me/medcancel-claims', listMyMedcancelClaims);
router.delete('/me/medcancel-claims/:id', deleteMyMedcancelClaim);
router.get('/me/medcancel-policy', getMyMedcancelPolicy);
router.get('/medcancel-policy', getMedcancelPolicy);
router.put('/medcancel-policy', putMedcancelPolicy);
router.get('/holiday-pay-policy', getHolidayPayPolicy);
router.put('/holiday-pay-policy', putHolidayPayPolicy);
router.get('/percentage-pay-policy', getPercentagePayPolicy);
router.put('/percentage-pay-policy', putPercentagePayPolicy);
router.get('/holidays', listAgencyHolidays);
router.get('/me/holidays', listMyAgencyHolidays);
router.post('/holidays', createAgencyHoliday);
router.delete('/holidays/:id', deleteAgencyHoliday);
router.post('/me/reimbursement-claims', ...createMyReimbursementClaim);
router.post('/users/:userId/reimbursement-claims', ...createUserReimbursementClaim);
router.get('/me/reimbursement-claims', listMyReimbursementClaims);
router.put('/me/reimbursement-claims/:id', ...updateMyReimbursementClaim);
router.delete('/me/reimbursement-claims/:id', deleteMyReimbursementClaim);
router.post('/me/company-card-expenses', ...createMyCompanyCardExpense);
router.post('/users/:userId/company-card-expenses', ...createUserCompanyCardExpense);
router.get('/me/company-card-expenses', listMyCompanyCardExpenses);
router.put('/me/company-card-expenses/:id', ...updateMyCompanyCardExpense);
router.delete('/me/company-card-expenses/:id', deleteMyCompanyCardExpense);
router.post('/me/time-claims', ...createMyTimeClaim);
router.post('/users/:userId/time-claims', createUserTimeClaim);
router.post('/users/:userId/external-meetings', createPayrollExternalMeeting);
router.get('/me/recurring-payments', listRecurringPayments);
router.get('/users/:userId/recurring-payments', listRecurringPayments);
router.post('/users/:userId/recurring-payments', saveRecurringPayment);
router.patch('/users/:userId/recurring-payments/:id', stopRecurringPayment);
router.get('/me/time-claims', listMyTimeClaims);

// Hourly indirect time log (service types + clock session)
router.get('/me/indirect-service-types', listMyIndirectServiceTypes);
router.get('/indirect-service-types', listIndirectServiceTypes);
router.get('/indirect-service-types/assigned-users', getUsersAssignedToType);
router.post('/indirect-service-types/:typeId/assign', assignUserToServiceType);
router.delete('/indirect-service-types/:typeId/assign/:userId', unassignUserFromServiceType);
router.post('/indirect-service-types/:typeId/assign-bulk', bulkAssignServiceType);
router.post('/indirect-service-types', createIndirectServiceType);
router.patch('/indirect-service-types/:id', updateIndirectServiceType);
router.delete('/indirect-service-types/:id', deleteIndirectServiceType);
router.get('/users/:userId/log-time-duties', getUserLogTimeDuties);
router.put('/users/:userId/log-time-duties', putUserLogTimeDuties);
router.get('/me/indirect-time-session', getMyIndirectTimeSession);
router.post('/me/indirect-time-session/clock-in', clockInIndirectTime);
router.post('/me/indirect-time-session/break', breakIndirectTime);
router.post('/me/indirect-time-session/clock-out', clockOutIndirectTime);
router.patch('/me/indirect-time-session/:id/clock-out', adjustIndirectTimeClockOut);
router.get('/me/event-time', listMyEventTime);
router.patch('/me/event-time/:punchInId', patchMyEventTime);
router.patch('/me/time-claims/:id', updateMyTimeClaim);
router.delete('/me/time-claims/:id', deleteMyTimeClaim);
router.get('/me/assigned-schools', listMyAssignedSchoolsForPayroll);
router.get('/users/:userId/assigned-schools', listUserAssignedSchoolsForPayroll);
router.get('/other-rate-titles', getPayrollOtherRateTitles);
router.put('/other-rate-titles', putPayrollOtherRateTitlesForAgency);
router.put('/other-rate-titles/users/:userId', putPayrollOtherRateTitlesForUser);
router.get('/event-type-rate-maps', getPayrollEventTypeRateMaps);
router.put('/event-type-rate-maps', putPayrollEventTypeRateMaps);
router.get('/periods/:id/manual-pay-lines', listPayrollManualPayLines);
router.post('/periods/:id/manual-pay-lines', createPayrollManualPayLine);
router.post('/periods/:id/manual-bulk', createPayrollManualBulk);
router.patch('/periods/:id/manual-pay-lines/:lineId', updatePayrollManualPayLine);
router.delete('/periods/:id/manual-pay-lines/:lineId', deletePayrollManualPayLine);
router.get('/meeting-attendance', listMeetingAttendance);
router.post('/meeting-attendance/sync', syncMeetingAttendance);
router.get('/todo-templates', listPayrollTodoTemplates);
router.post('/todo-templates', createPayrollTodoTemplate);
router.patch('/todo-templates/:templateId', patchPayrollTodoTemplate);
router.delete('/todo-templates/:templateId', deletePayrollTodoTemplate);
router.get('/periods/:id/todos', listPayrollPeriodTodos);
router.post('/periods/:id/todos', createPayrollPeriodTodo);
router.patch('/periods/:id/todos/:todoId', patchPayrollPeriodTodo);
router.delete('/periods/:id/todos/:todoId', deletePayrollPeriodTodo);
router.get('/periods/:id/wizard-progress', getPayrollWizardProgress);
router.put('/periods/:id/wizard-progress', putPayrollWizardProgress);
router.get('/periods/:id/compliance-digest', getPayrollComplianceDigest);
router.post('/periods/:id/compliance-preview', postPayrollCompliancePreview);
router.post('/periods/:id/compliance-send', postPayrollComplianceSend);
router.post('/periods/:id/compliance-send-all', postPayrollComplianceSendAll);
router.post('/periods/:id/compliance-unlock-check', postPayrollComplianceUnlockCheck);
router.put('/compliance/session-mute', putPayrollComplianceSessionMute);
router.get('/schedule-settings', getAgencyPayrollScheduleSettings);
router.put('/schedule-settings', putAgencyPayrollScheduleSettings);
router.post('/periods/cleanup-future', cleanupFuturePayrollPeriods);
router.get('/agency-schools', listAgencySchoolsForPayroll);
router.get('/office-locations', listOfficeLocationsForPayroll);
router.get('/me/assigned-offices', listMyAssignedOfficesForPayroll);
router.get('/users/:userId/assigned-offices', listUserAssignedOfficesForPayroll);
router.post('/office-locations', createOfficeLocationForPayroll);
router.patch('/office-locations/:locationId', updateOfficeLocationForPayroll);
router.get('/me/home-address', getMyHomeAddress);
router.put('/me/home-address', updateMyHomeAddress);
router.get('/users/:userId/home-address', getUserHomeAddress);
router.put('/users/:userId/home-address', updateUserHomeAddress);
router.get('/me/pto-balances', getMyPtoBalances);
router.get('/users/:userId/pto-balances', getUserPtoBalances);
router.post('/me/pto-requests', ...createMyPtoRequest);
router.post('/users/:userId/pto-requests', ...createUserPtoRequest);
router.get('/me/pto-requests', listMyPtoRequests);
router.delete('/me/pto-requests/:id', deleteMyPtoRequest);
router.patch('/org-address/:orgId', updateOrganizationAddressForPayroll);
router.patch('/office-address/:locationId', updateOfficeLocationAddressForPayroll);
router.get('/mileage-claims', listMileageClaims);
router.get('/mileage-annual-summary', getMileageAnnualSummary);
router.patch('/mileage-claims/:id', patchMileageClaim);
router.get('/medcancel-claims', listMedcancelClaims);
router.patch('/medcancel-claims/:id', patchMedcancelClaim);
router.get('/supervision-policy', getSupervisionPolicy);
router.put('/supervision-policy', putSupervisionPolicy);
router.get('/supervision-accounts', listSupervisionAccountsForAgency);
router.get('/supervision-sheet', listAgencySupervisionSheetAccounts);
router.put('/supervision-sheet', bulkUpdateAgencySupervisionAccounts);
router.get('/reimbursement-claims', listReimbursementClaims);
router.patch('/reimbursement-claims/:id', patchReimbursementClaim);
router.get('/company-card-expenses', listCompanyCardExpenses);
router.patch('/company-card-expenses/:id', patchCompanyCardExpense);
router.get('/expenses', listExpenses);
router.get('/expenses/export.csv', downloadExpensesCsv);
router.post('/expenses/:type/:id/drive', uploadExpenseReceiptToDrive);
router.post('/claims/batch', batchPayrollClaims);
router.get('/time-claims', listTimeClaims);
router.get('/time-claims/:id', getTimeClaim);
router.get('/time-claims/:id/meeting-attendance', getTimeClaimMeetingAttendance);
router.get('/event-time-submissions', listEventTimeSubmissions);
router.patch('/event-time-submissions/:punchInId', patchEventTimeSubmission);
router.patch('/time-claims/:id', patchTimeClaim);
router.get('/holiday-bonus-claims', listHolidayBonusClaims);
router.patch('/holiday-bonus-claims/:id', patchHolidayBonusClaim);
router.get('/pto-policy', getPtoPolicy);
router.put('/pto-policy', putPtoPolicy);
router.get('/pto-accounts', listAgencyPtoAccounts);
router.put('/pto-accounts', bulkUpdateAgencyPtoAccounts);
router.get('/users/:userId/pto-account', getUserPtoAccount);
router.put('/users/:userId/pto-account', upsertUserPtoAccount);
router.get('/users/:userId/salary-positions', listUserSalaryPositions);
router.post('/users/:userId/salary-positions', upsertUserSalaryPosition);
router.delete('/users/:userId/salary-positions/:positionId', deleteUserSalaryPosition);
router.post('/users/:userId/switch-hourly-dual-rate-contract', switchUserHourlyDualRateContract);
router.get('/pending-submissions-summary', getPendingSubmissionsSummary);
router.get('/pto-requests', listPtoRequests);
router.patch('/pto-requests/:id', patchPtoRequest);
router.get('/agency-users', listPayrollAgencyUsers);
router.get('/rate-templates', listPayrollRateTemplates);
router.get('/rate-templates/:id', getPayrollRateTemplate);
router.post('/rate-templates/from-user', createPayrollRateTemplateFromUser);
router.patch('/rate-templates/:id', renamePayrollRateTemplate);
router.delete('/rate-templates/:id', deletePayrollRateTemplate);
router.post('/rate-templates/:id/apply', applyPayrollRateTemplateToUser);

// CSV import into a period
// IMPORTANT: register the "auto" route BEFORE any ":id" routes
// and constrain ":id" to digits so "/periods/auto/import" doesn't get treated as id="auto".
router.post('/periods/auto/import', ...importPayrollAuto);
router.post('/periods/auto/detect', ...detectPayrollAuto);
router.post('/periods/batch-catch-up', ...batchCatchUp);
router.post('/periods/:id(\\d+)/import', ...importPayrollCsv);
router.post('/periods/:id(\\d+)/supervision/import', ...importSupervisionCsv);

// Payroll Tools (read-only, no persistence)
router.post('/tools/payroll/compare', ...toolComparePayrollFiles);
router.post('/tools/payroll/viewer', ...toolPreviewPayrollFileStaging);

// Compensation levels (agency-wide definitions + per-user assignment)
router.get('/compensation-levels', listCompensationLevels);
router.put('/compensation-levels', saveCompensationLevels);
router.get('/users/:userId/compensation-level', getUserCompensationLevel);
router.post('/users/:userId/compensation-level', assignUserCompensationLevel);
router.delete('/users/:userId/compensation-level', removeUserCompensationLevel);

// New pay system (category/level rates, deferred Go activation, calculator)
router.get('/pay-system/status', getPaySystemStatus);
router.get('/pay-system/rates', listPaySystemRates);
router.put('/pay-system/rates', savePaySystemRates);
router.post('/pay-system/transition', transitionToPaySystem);
router.get('/pay-system/assignments', listPaySystemAssignments);
router.put('/pay-system/pending', savePaySystemPending);
router.delete('/pay-system/pending', clearPaySystemPending);
router.post('/pay-system/go', goPaySystem);
router.get('/pay-system/my-rates', getMyPaySystemRates);
router.post('/pay-system/estimate', estimatePaySystem);
router.post('/pay-system/estimate-scenario', estimatePaySystemScenario);
router.patch('/users/:userId/pay-system-flags', updateUserPaySystemFlags);

// User payroll history
router.get('/users/:userId/periods', listUserPayroll);
router.get('/me/periods', listMyPayroll);
router.get('/me/dashboard-summary', getMyDashboardSummary);
router.get('/me/bonus-notices', getMyBonusNotices);
router.get('/supervisee/:superviseeId/dashboard-summary', getSuperviseeDashboardSummary);
router.get('/me/current-tier', getMyCurrentTier);
router.get('/users/:userId/current-tier', getUserCurrentTier);
router.get('/me/compensation', getMyCompensation);

// ADP export (stub/job log)
router.post('/periods/:id/adp/export', requestAdpExport);

// Per-user time submission categories
router.get('/user-time-categories',        getUserTimeCategories);
router.post('/user-time-categories',       upsertUserTimeCategory);
router.delete('/user-time-categories/:id', deleteUserTimeCategory);
router.get('/my-time-categories',          getMyTimeCategories);

export default router;
