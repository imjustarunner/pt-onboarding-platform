import { postPhoneFollowup } from '../controllers/phoneFollowupTicket.controller.js';
import { requirePhoneWorkflowAdmin, getPhoneWorkflow, savePhoneWorkflow, previewPhoneWorkflowRoute } from '../controllers/phoneWorkflow.controller.js';
import { requireCommunicationReviewer, listReview, updateReview } from '../controllers/communicationReview.controller.js';
import express from 'express';
import { requireTransitionManager } from '../controllers/transitionWeek.controller.js';
import { listPhoneEnrollmentQueue, getPhoneEnrollmentEvidence, linkPhoneEnrollment } from '../controllers/smsPhoneEnrollment.controller.js';
import { authenticate, requireAgencyAccess, requireAgencyAdmin } from '../middleware/auth.middleware.js';
import {
  addManualNumber,
  addPlatformNumber,
  assignNumber,
  setSmsAccess,
  getAgencySmsSettings,
  getAgencySmsUsage,
  getNumberRules,
  listAgencyNumbers,
  listPlatformNumbers,
  getAgencyWebhookStatus,
  listUserAvailableNumbers,
  listUserAssignedNumbers,
  purchaseNumber,
  releaseNumber,
  resolveOutboundPreview,
  resolveReminderPreview,
  searchAvailableNumbers,
  syncAgencyWebhooks,
  getClientConsentStates,
  updateClientConsentState,
  unassignNumber,
  updateAgencySmsSettings,
  updateNumberPurpose,
  upsertNumberRules
} from '../controllers/smsNumbers.controller.js';
import { agencyCombinedVerbalApproval, getAgencySmsRegistrations, saveAgencySmsRegistration, recordAgencySmsConsent, sendAgencyMarketingSms } from '../controllers/smsNumbers.controller.js';
import { getIntakeConsentAudit, getIntakeConsentEvidence, listConsentRequests, createConsentRequest, reviewConsentRequest, downloadConsentEvidence } from './smsConsent.routes.js';

const router = express.Router();

router.use(authenticate);
router.get('/agency/:agencyId/phone-enrollments', requireTransitionManager, listPhoneEnrollmentQueue);
router.get('/agency/:agencyId/phone-enrollments/:id/evidence', requireTransitionManager, getPhoneEnrollmentEvidence);
router.post('/agency/:agencyId/phone-enrollments/:id/review', requireTransitionManager, linkPhoneEnrollment);
router.post('/agency/:agencyId/phone-followups', postPhoneFollowup);
router.get('/agency/:agencyId/phone-workflow', requirePhoneWorkflowAdmin, getPhoneWorkflow);
router.put('/agency/:agencyId/phone-workflow', requirePhoneWorkflowAdmin, savePhoneWorkflow);
router.post('/agency/:agencyId/phone-workflow/preview', requirePhoneWorkflowAdmin, previewPhoneWorkflowRoute);
router.get('/agency/:agencyId/review-queue', requireAgencyAccess, requireCommunicationReviewer, listReview);
router.patch('/agency/:agencyId/review-queue/:id', requireAgencyAccess, requireCommunicationReviewer, updateReview);

// Agency-level settings (feature flags)
router.get('/agency/:agencyId/settings', requireAgencyAccess, getAgencySmsSettings);
router.put('/agency/:agencyId/settings', requireAgencyAdmin, updateAgencySmsSettings);
router.get('/agency/:agencyId/registrations', requireAgencyAdmin, getAgencySmsRegistrations);
router.put('/agency/:agencyId/registrations', requireAgencyAdmin, saveAgencySmsRegistration);
router.get('/agency/:agencyId/combined-verbal-approval', requireAgencyAdmin, agencyCombinedVerbalApproval);
router.put('/agency/:agencyId/combined-verbal-approval', requireAgencyAdmin, agencyCombinedVerbalApproval);
router.post('/agency/:agencyId/consents', requireAgencyAdmin, recordAgencySmsConsent);
router.post('/agency/:agencyId/marketing-send', requireAgencyAdmin, sendAgencyMarketingSms);
router.get('/agency/:agencyId/consent-requests', requireAgencyAdmin, listConsentRequests);
router.post('/agency/:agencyId/consent-requests', requireAgencyAdmin, createConsentRequest);
router.post('/agency/:agencyId/consent-requests/:requestId/review', requireAgencyAdmin, reviewConsentRequest);
router.get('/agency/:agencyId/consent-requests/:requestId/evidence', requireAgencyAdmin, downloadConsentEvidence);

router.get('/agency/:agencyId/intake-consent-audit', requireAgencyAdmin, getIntakeConsentAudit);
router.get('/agency/:agencyId/intake-consent-audit/:clientId/evidence', requireAgencyAdmin, getIntakeConsentEvidence);

// Agency numbers
router.get('/agency/:agencyId', requireAgencyAccess, listAgencyNumbers);
router.post('/agency/:agencyId/search', requireAgencyAdmin, searchAvailableNumbers);
router.post('/agency/:agencyId/buy', requireAgencyAdmin, purchaseNumber);
router.post('/agency/:agencyId/add', requireAgencyAdmin, addManualNumber);
router.get('/agency/:agencyId/webhooks/status', requireAgencyAdmin, getAgencyWebhookStatus);
router.post('/agency/:agencyId/webhooks/sync', requireAgencyAdmin, syncAgencyWebhooks);
router.get('/agency/:agencyId/usage', requireAgencyAccess, getAgencySmsUsage);

// Platform (Plot Twist HQ) contact numbers — superadmin only
router.get('/platform', listPlatformNumbers);
router.post('/platform/add', addPlatformNumber);

// Number lifecycle
router.patch('/:numberId/purpose', updateNumberPurpose);
router.delete('/:numberId', releaseNumber);
router.post('/assign', assignNumber);
router.post('/set-sms-access', setSmsAccess);
router.post('/unassign', unassignNumber);

// Rules
router.get('/:numberId/rules', getNumberRules);
router.put('/:numberId/rules', upsertNumberRules);

// Current user available numbers
router.get('/available', listUserAvailableNumbers);
// User's assigned numbers (admin or self)
router.get('/user/:userId/assigned', listUserAssignedNumbers);
router.get('/resolve', resolveOutboundPreview);
router.get('/resolve-reminder', resolveReminderPreview);
router.get('/consent/client/:clientId', getClientConsentStates);
router.put('/consent/client/:clientId', updateClientConsentState);

export default router;
