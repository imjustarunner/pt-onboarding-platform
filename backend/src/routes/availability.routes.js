import {getContractSchedulingExpectation} from '../controllers/contractSchedulingExpectation.controller.js';
import {getServices,putServices,getSettings,saveSettings,checkSettings,snoozeReminder,getMyReminders,enableWaitlist} from '../controllers/providerAvailabilitySettings.controller.js';
import { getEnrollmentWaitlist } from '../controllers/providerEnrollmentWaitlist.controller.js';
import express from 'express';
import { listDayCancellationAgencies, previewDayCancellation, completeDayCancellationFollowUp, applyDayCancellation, resumeDayCancellation, rewriteDayCancellation, previewDayCancellationEmail, deleteCanceledCalendarItem } from '../controllers/providerDayCancellation.controller.js';
import {getWorkspace,deletePublication,movePublication} from '../controllers/providerAvailabilityWorkspace.controller.js';
import { authenticate, requireActiveStatus } from '../middleware/auth.middleware.js';
import { requireSkillBuildersSchoolProgramForAgencyContext } from '../middleware/skillBuildersSchoolProgram.middleware.js';
import {
  listProgramCompanyEventsForCoordinator,
  postBackfillSkillsGroupCompanyEvents,
  reviewProgramRetirement, postProgramCompanyEventForCoordinator
} from '../controllers/companyEvents.controller.js';
import {
  getMyAvailabilityPending,
  getMyVirtualWorkingHours,
  putMyVirtualWorkingHours,
  patchMyVirtualWorkingHoursRow,
  getProviderWeekAvailability,
  createMyOfficeAvailabilityRequest,
  createMySchoolAvailabilityRequest,
  submitMySkillBuilderAvailability,
  confirmMySkillBuilderAvailability,
  confirmMySupervisedAvailability,
  listOfficeAvailabilityRequests,
  getOfficeRequestAssignmentOptions,
  assignTemporaryOfficeFromRequest,
  denyOfficeAvailabilityRequest,
  denySchoolAvailabilityRequest,
  withdrawMySchoolAvailabilityRequest,
  unrequestAllMyAvailabilityRequests,
  listSchoolAvailabilityRequests,
  assignSchoolFromRequest,
  approveScheduleAdjustmentFromRequest,
  listAvailableSkills,
  upsertAvailableSkill,
  deactivateAvailableSkill,
  setProviderSkills,
  listProvidersForAvailability,
  listIntakeAvailabilityCards,
  providerAvailabilityDashboard,
  hourlyWorkerDirectIndirectDashboard,
  agencyProviderNoNoteDraftUnpaidDashboard,
  providerAppTracker,
  searchAvailability,
  getAdminPendingCounts,
  listSkillBuildersScopeOptions,
  listSkillBuildersAvailability,
  getSkillBuilderSettings,
  putSkillBuilderSettings,
  listPublicAppointmentRequests,
  setPublicAppointmentRequestStatus,
  getPublicProviderLinkInfo,
  rotatePublicProviderLinkKey
} from '../controllers/availability.controller.js';

import { getSchoolWeekdays, putSchoolWeekdays, pushSchoolWeekdays, putSchoolProviderFocus, postSchoolWeekdaysOpened, getSchoolWeekdayProgress,postSchoolWeekdayEmailReminder } from '../controllers/schoolWeekdayAvailability.controller.js';

const router = express.Router();

router.use(authenticate);
router.put('/providers/:providerId/school-service-focus', requireActiveStatus, putSchoolProviderFocus);
router.get('/providers/:providerId/school-weekdays', requireActiveStatus, getSchoolWeekdays);
router.post('/providers/:providerId/school-weekdays/opened', requireActiveStatus, postSchoolWeekdaysOpened);
router.get('/admin/school-weekdays/progress', requireActiveStatus, getSchoolWeekdayProgress);
router.post('/admin/school-weekdays/:providerId/email-reminder',requireActiveStatus,postSchoolWeekdayEmailReminder);
router.put('/providers/:providerId/school-weekdays', requireActiveStatus, putSchoolWeekdays);
router.post('/admin/school-weekdays/request', requireActiveStatus, pushSchoolWeekdays);
router.get('/providers/:providerId/day-cancellation', requireActiveStatus, resumeDayCancellation);
router.get('/providers/:providerId/day-cancellation/agencies', requireActiveStatus, listDayCancellationAgencies);
router.post('/providers/:providerId/day-cancellation/preview', requireActiveStatus, previewDayCancellation);
router.post('/providers/:providerId/day-cancellation/email-preview', requireActiveStatus, previewDayCancellationEmail);
router.post('/providers/:providerId/day-cancellation/rewrite', requireActiveStatus, rewriteDayCancellation);
router.post('/providers/:providerId/day-cancellation/:token/follow-up', requireActiveStatus, completeDayCancellationFollowUp);
router.post('/providers/:providerId/day-cancellation/:token/apply', requireActiveStatus, applyDayCancellation);
router.delete('/providers/:providerId/calendar/canceled/:type/:id', requireActiveStatus, deleteCanceledCalendarItem);
router.get('/providers/:providerId/contract-scheduling-expectation', getContractSchedulingExpectation);
router.get('/providers/:providerId/enrollment-waitlist', getEnrollmentWaitlist);
router.get('/admin/enrollment-waitlist', getEnrollmentWaitlist);
router.get('/providers/:providerId/workspace', getWorkspace);
router.delete('/providers/:providerId/publications/:kind/:id', deletePublication);
router.patch('/providers/:providerId/publications/:kind/:id', movePublication);
router.get('/me/opening-reminders', getMyReminders);
router.get('/providers/:providerId/services', getServices);
router.put('/providers/:providerId/services', putServices);
router.get('/providers/:providerId/public-settings', getSettings);
router.put('/providers/:providerId/public-settings', saveSettings);
router.post('/providers/:providerId/public-settings/check', checkSettings);
router.post('/providers/:providerId/public-settings/snooze', snoozeReminder);
router.post('/providers/:providerId/public-settings/waitlist', enableWaitlist);


router.get('/me/pending', getMyAvailabilityPending);
router.get('/providers/:providerId/virtual-working-hours', getMyVirtualWorkingHours);
router.put('/providers/:providerId/virtual-working-hours', putMyVirtualWorkingHours);
router.patch('/providers/:providerId/virtual-working-hours/:id', patchMyVirtualWorkingHoursRow);

router.get('/me/virtual-working-hours', getMyVirtualWorkingHours);
router.put('/me/virtual-working-hours', putMyVirtualWorkingHours);
router.patch('/me/virtual-working-hours/:id', patchMyVirtualWorkingHoursRow);
router.get('/providers/:providerId/week', getProviderWeekAvailability);
router.post('/office-requests', createMyOfficeAvailabilityRequest);
router.post('/school-requests', createMySchoolAvailabilityRequest);
router.post('/me/school-requests/:id/withdraw', withdrawMySchoolAvailabilityRequest);
router.post('/me/requests/unrequest-all', unrequestAllMyAvailabilityRequests);
router.post('/me/skill-builder/submit', requireSkillBuildersSchoolProgramForAgencyContext, submitMySkillBuilderAvailability);
router.post('/me/skill-builder/confirm', requireSkillBuildersSchoolProgramForAgencyContext, confirmMySkillBuilderAvailability);
router.post('/me/supervised/confirm', confirmMySupervisedAvailability);

// Admin/staff tools (RBAC is enforced inside controller)
router.get('/admin/office-requests', listOfficeAvailabilityRequests);
router.get('/admin/office-requests/:id/assign-options', getOfficeRequestAssignmentOptions);
router.post('/admin/office-requests/:id/assign-temporary', assignTemporaryOfficeFromRequest);
router.post('/admin/office-requests/:id/deny', denyOfficeAvailabilityRequest);
router.get('/admin/school-requests', listSchoolAvailabilityRequests);
router.post('/admin/school-requests/:id/assign', assignSchoolFromRequest);
router.post('/admin/school-requests/:id/approve-adjustment', approveScheduleAdjustmentFromRequest);
router.post('/admin/school-requests/:id/deny', denySchoolAvailabilityRequest);

router.get('/admin/skills', listAvailableSkills);
router.post('/admin/skills', upsertAvailableSkill);
router.post('/admin/skills/:skillId/deactivate', deactivateAvailableSkill);
router.put('/admin/providers/:providerId/skills', setProviderSkills);
router.get('/admin/providers', listProvidersForAvailability);
router.get('/admin/intake-cards', listIntakeAvailabilityCards);

router.get('/admin/pending-counts', getAdminPendingCounts);
router.get('/admin/skill-builders/options', requireSkillBuildersSchoolProgramForAgencyContext, listSkillBuildersScopeOptions);
router.get('/admin/skill-builders', requireSkillBuildersSchoolProgramForAgencyContext, listSkillBuildersAvailability);
router.get('/admin/skill-builder-settings', requireSkillBuildersSchoolProgramForAgencyContext, getSkillBuilderSettings);
router.put('/admin/skill-builder-settings', requireSkillBuildersSchoolProgramForAgencyContext, putSkillBuilderSettings);
router.get('/admin/program-retirement-review', reviewProgramRetirement);
router.get('/admin/program-company-events', requireSkillBuildersSchoolProgramForAgencyContext, listProgramCompanyEventsForCoordinator);
router.post('/admin/program-company-events', requireSkillBuildersSchoolProgramForAgencyContext, postProgramCompanyEventForCoordinator);
router.post('/admin/backfill-skills-group-company-events', requireSkillBuildersSchoolProgramForAgencyContext, postBackfillSkillsGroupCompanyEvents);
router.get('/admin/provider-availability-dashboard', providerAvailabilityDashboard);
router.get('/admin/hourly-worker-direct-indirect', hourlyWorkerDirectIndirectDashboard);
router.get('/admin/no-note-draft-unpaid', agencyProviderNoNoteDraftUnpaidDashboard);
router.get('/admin/provider-app-tracker', providerAppTracker);
router.get('/admin/search', searchAvailability);
router.get('/admin/public-appointment-requests', listPublicAppointmentRequests);
router.post('/admin/public-appointment-requests/:id/status', setPublicAppointmentRequestStatus);
router.get('/admin/public-provider-link', getPublicProviderLinkInfo);
router.post('/admin/public-provider-link/rotate-key', rotatePublicProviderLinkKey);

export default router;
