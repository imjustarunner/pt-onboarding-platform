import { importedIntakeDiagnosisRepair } from '../controllers/importedIntakeDiagnosisRepair.controller.js';
import { intakeSourceHandler } from '../controllers/intakeSourceImport.controller.js';
import { intakeSectionAmendments } from '../controllers/intakeSectionAmendment.controller.js';
import {transitionClientImportAccess} from '../middleware/transitionClientImport.middleware.js';
import { listClientRelationships, changeClientSibling } from '../controllers/clientRelationships.controller.js';
import { getClientCreationDraft,saveClientCreationDraft } from '../controllers/clientCreationDraft.controller.js';
import { requireClinicalStaffSecurity } from '../middleware/clinicalStaffSecurity.middleware.js';
import { receiveClientDocument } from '../middleware/clientDocumentUpload.middleware.js';
import { chartHistoryAccess,listClientChartHistory,uploadClientChartHistory,viewClientChartHistory,checkClientChartHistory } from '../controllers/clientChartHistory.controller.js';
import {
  createClientAlertHandler,
  dismissClientAlertHandler,
  listClientAlertsHandler,
  listPendingClientAlertsHandler
} from '../controllers/clientAlerts.controller.js';
import { getClientChartSetup } from '../controllers/chartSetup.controller.js';
import { getChartImportDraft, getChartImportDrafts, saveChartImportDraft, importChartSection, reviewChartImportContacts, getChartSupplementaryRecords,startChartRecordsImport,finishChartRecordsImport,prepareChartContactGuardian,reviewImportedBillingContact } from '../controllers/clientChartImport.controller.js';
import { getClientPayerReadiness, searchClientPayers, linkClientPayer, automateClientPayers } from '../controllers/clientChartPayer.controller.js';
import {getClientImportCandidates,mergeClientRecordsImport,setupClientImportSchool} from '../controllers/clientImportCandidates.controller.js';
import rateLimit from 'express-rate-limit';
import {getStaffReminderConsent,saveStaffReminderConsent,saveStaffReminderEmailPreference,sendStaffProviderTextConsentRequest} from '../controllers/staffVerbalReminderConsent.controller.js';
import { listSchoolAbsenceHistory } from '../controllers/schoolAbsenceHistory.controller.js';
import * as clientPortalInvites from '../controllers/clientPortalInvites.controller.js';
import { listClientNotificationHistory } from '../controllers/clientNotificationHistory.controller.js';
import { listClientSecureMessages, getClientSecureMessage } from '../controllers/clientSecureMessages.controller.js';
import express from 'express';
import * as serviceEnrollments from '../controllers/clientServiceEnrollment.controller.js';
import { getClientCareBillingSummary, getClientCareInsuranceLabels, getClientCoverageAdmission, getClientAfterHoursSelfPay, saveClientAfterHoursSelfPay } from '../controllers/clientCareBillingSummary.controller.js';
import { previewClientPaymentFollowup, requestClientPaymentFollowup } from '../controllers/clientPaymentFollowup.controller.js';
import { getClientAccountSupport, getClientOperationalStatus } from '../controllers/clientAccountSupport.controller.js';
import {caseloadSessionDates,clientQuickViewTasks} from '../controllers/clientQuickView.controller.js';
import {
  postSchoolDocumentClassification,
  claimPaperProcessing,
  releasePaperProcessing,
  getPaperProcessingDuplicates,
  postPaperProcessingFollowUp,
  postPaperProcessingOverride,
  getPaperProcessingHistory
} from '../controllers/clientOnboarding.controller.js';
import {clientCareOverview,clientOverviewEssentials,saveClientFiscalBaseline,clientChartAppointments,clientChecklistEvidence,waiveClientAttendanceStrike} from '../controllers/clientCareOverview.controller.js';
import {requireClinicalChart} from '../middleware/medicalBilling.middleware.js';
import { excludeSupportClinicalContent } from '../middleware/supportContentAccess.middleware.js';
import { getSupportClientInsurance, saveSupportClientInsurance } from '../controllers/clientInsurance.controller.js';
import { requireActiveStatus } from '../middleware/auth.middleware.js';
import { body } from 'express-validator';
import {
  getClients,
  getClientsForUser,
  getArchivedClients,
  getInactiveClients,
  getInactiveClientProviderOptions,
  getClientNameDuplicates,
  getClientById,
  createClient,
  previewNewClientDemographics,
  updateClient,
  graduateClientType,
  updateClientStatus,
  postNoteAidSetupComplete,
  postNoteAidClaimUnassigned,
  unarchiveClient,
  terminateClient,
  markClientInactive,
  getClientClosureReview,
  getClientTerminationWorkflow, postClientTerminationWorkflow, getClientTerminationWorkflowNote,
  getClientTerminationProviders,
  getEnrollmentFollowup,
  previewEnrollmentFollowup,
  postEnrollmentFollowup,
  reopenClientEnrollment,
  reactivateClient,
  bulkPromoteSchoolYear,
  bulkCreateClientRenewals,
  rolloverSchoolYear,
  assignProvider,
  deleteBulkImportedClients,
  getClientHistory,
  getClientPaperworkHistory,
  createClientPaperworkHistory,
  getClientDocumentStatus,
  updateClientDocumentStatus,
  getClientNotes,
  getClientAdminNote,
  createClientNote,
  getClientDailyNotes,
  upsertClientDailyNote,
  upsertClientAdminNote,
  setClientIdentifierCode,
  generateClientIdentifierCode,
  markClientNotesRead,
  updateClientComplianceChecklist,
  getClientAccessLog,
  getClientClinicalResponses,
  updateClientClinicalResponses,
  getClientInsuranceCard,
  getClientDemographics,
  parseClientDemographicsImport,
  importClientDemographics,
  logClientProfileView,
  listClientAffiliations,
  upsertClientAffiliation,
  removeClientAffiliation,
  listClientAgencyAffiliations,
  upsertClientAgencyAffiliation,
  removeClientAgencyAffiliation,
  listClientProviderAssignments,
  listClientEventAssignments,
  listClientEventRegistrationSwitchOptions,
  switchClientEventRegistrationHandler,
  upsertClientProviderAssignment,
  removeClientProviderAssignment,
  deleteClient,
  getClientDeletePreviewHandler,
  getBulkClientsDeletePreviewHandler,
  bulkDeleteDevFillClients
} from '../controllers/client.controller.js';
import {
  listClientSchoolRoiAccess,
  viewClientSignedSchoolRoi,
  updateClientSchoolRoiAccess,
  updateClientSchoolRoiExpiration,
  updateClientSchoolRoiSigningConfig,
  issueClientSchoolRoiSigningLink,
  trackClientSchoolRoiSigningLinkCopied,
  sendClientSchoolRoiSigningText,
  sendClientSchoolRoiSigningEmail
} from '../controllers/clientSchoolRoiAccess.controller.js';
import { listClientGuardians, upsertClientGuardian, updateClientGuardian, removeClientGuardian, restoreClientGuardian } from '../controllers/clientGuardian.controller.js';
import { getClientGuardianWaiverAudit } from '../controllers/guardianWaiver.controller.js';
import {
  listClientCommunications,
  getClientEmailConversation,
  downloadClientConversationAttachment,
  exportClientCommunications,
  getClientCommunicationBody,
  listClientSmsAudit
} from '../controllers/clientCommunications.controller.js';
import { getOnboardingChecklist, putOnboardingDocs, postMarkPacketSignature, listPaperPacketDocuments, getPaperProcessing, viewPaperProcessingDocument, checkPaperProcessingDocument, putPaperProcessing, postPaperProcessing, postAcknowledgeRoiStaff, postWaiveNewPacketFlag, putOnboardingRoiExpiration, postCompleteStaffOnboarding, getOnboardingQueue, getProviderOnboardingQueue } from "../controllers/clientOnboarding.controller.js";
import {
  getClientDisclosure,
  requireClientDisclosure
} from '../controllers/clientDisclosure.controller.js';
import {
  getClientIntakeNote,
  removeImportedClientIntakeNote,
  generateClientIntakeNote,
  confirmClientIntakeDiagnosis,
  finalizeClientIntakeNote,
  getClientRecordsCopyBlocks,
  importClientIntakeNote,
  updateClientIntakeNoteSections,
  evaluateIntakeDiagnosisJustification,
  regenerateClientIntakeNote
} from '../controllers/clientIntakeNote.controller.js';
import {
  getClientAgencyIntake,
  putClientAgencyIntake,
  getClientYearDisposition,
  getClientLifecycleHistoryHandler,
  putClientSpringUpdate,
  putClientFallConfirmation,
  putClientAgencyClearance,
  putClientFallReassignment,
  putClientWaitlistResolution,
  putClientRoiFollowup,
  postConfirmServicesStarted
} from '../controllers/clientLifecycle.controller.js';
import { authenticate, requireBackofficeAdmin, requireGuardianListAccess } from '../middleware/auth.middleware.js';
import {previewBulkProviders,applyBulkProviders} from '../controllers/bulkClientProviderAssignment.controller.js';
import {
  getPeopleDuplicates as getClientDuplicates,
  getPeopleTests as getClientTests,
  getLinkedClientCharts,
  previewPeopleMerge as previewClientMerge,
  applyPeopleMerge as applyClientMerge,
  patchClientDemo,
  bulkPatchDemo as bulkPatchClientDemo
} from '../controllers/identityHygiene.controller.js';
import {
  listClientRenewals,
  previewClientRenewal,
  createClientRenewal,
  sendClientRenewal
} from '../controllers/clientRenewal.controller.js';
import {assignSmartUpdateItem,previewUpdateItem,remindAssignment,createAssignmentPackage,getClientUpdateCatalog,listClientUpdates,createClientUpdate,sendClientUpdate} from '../controllers/clientUpdate.controller.js';
import {
  listClientAffiliatedContacts,
  createClientAffiliatedContact,
  patchClientAffiliatedContact,
  deleteClientAffiliatedContact,
  inviteClientAffiliatedContactSms,
  inviteClientAffiliatedContactGuardian
} from '../controllers/clientContactAffiliation.controller.js';

import * as guardianDemographics from '../controllers/guardianDemographics.controller.js';
import { updateClientGuardianContact } from '../controllers/clientGuardianContact.controller.js';
import { putClientContactEmail } from '../controllers/clientContactEmail.controller.js';
import { getClientPrograms, getClientChartTypes, putClientChartTypes } from '../controllers/clientChartTypes.controller.js';
const router = express.Router();

// All client routes require authentication (controllers assume req.user is present)
router.use(authenticate);
router.use(transitionClientImportAccess);
router.post('/portal-invites/preview', clientPortalInvites.preview);
router.post('/portal-invites/send', clientPortalInvites.send);

// List clients (agency view)
router.get('/', getClients);
router.get('/creation-draft',requireActiveStatus,getClientCreationDraft);
router.put('/creation-draft',requireActiveStatus,saveClientCreationDraft);
router.post('/import-candidates',requireActiveStatus,getClientImportCandidates);
router.get('/for-user/:userId', getClientsForUser);
router.get('/archived', getArchivedClients);
router.get('/inactive/providers',getInactiveClientProviderOptions);
router.get('/inactive',getInactiveClients);
router.get('/name-duplicates', getClientNameDuplicates);
router.get('/duplicates', getClientDuplicates);
router.get('/tests', getClientTests);
router.get('/:id/linked-charts', getLinkedClientCharts);
router.post('/merge/preview', requireBackofficeAdmin, previewClientMerge);
router.post('/merge', requireBackofficeAdmin, applyClientMerge);
router.post('/demo/bulk', requireBackofficeAdmin, bulkPatchClientDemo);

// New Client Onboarding queue (must be before /:id)
router.post('/caseload-session-dates',requireActiveStatus,caseloadSessionDates);
router.get('/:id/relationships', requireActiveStatus, listClientRelationships);
router.put('/:id/relationships/siblings/:peerId', requireActiveStatus, changeClientSibling);
router.delete('/:id/relationships/siblings/:peerId', requireActiveStatus, changeClientSibling);
router.get('/:id/quick-view-tasks',requireActiveStatus,clientQuickViewTasks);
router.get('/:id/chart-appointments',requireActiveStatus,clientChartAppointments);
router.post('/:id/chart-appointments/:appointmentId/waive-strike',requireActiveStatus,waiveClientAttendanceStrike);
router.get('/:id/checklist-evidence',requireActiveStatus,clientChecklistEvidence);
router.get('/:id/overview-essentials',requireActiveStatus,clientOverviewEssentials);
router.get('/:id/care-overview',requireActiveStatus,requireClinicalChart,clientCareOverview);
router.post('/:id/fiscal-session-total',requireActiveStatus,requireClinicalChart,saveClientFiscalBaseline);
router.get('/onboarding-queue', getOnboardingQueue);
router.get('/provider-onboarding-queue', getProviderOnboardingQueue);

// Delete bulk-imported clients for an agency (admin only)
// DELETE /api/clients/bulk-import?agencyId=123&confirm=true
router.delete('/bulk-import', deleteBulkImportedClients);

// Documentation Hub: claim unassigned minimal clients (must be before /:id)
router.post('/note-aid/claim-unassigned', postNoteAidClaimUnassigned);

// Bulk actions
router.post('/bulk/promote-school-year', bulkPromoteSchoolYear);
router.post('/bulk/rollover-school-year', rolloverSchoolYear);
router.post('/bulk/renewals', requireBackofficeAdmin, bulkCreateClientRenewals);
router.post('/bulk/provider-preview',previewBulkProviders);
router.post('/bulk/provider-assignments',applyBulkProviders);

router.post('/demographics/preview', previewNewClientDemographics);

// Get client detail
router.get('/:id', getClientById);
router.patch('/:id/demo', requireBackofficeAdmin, patchClientDemo);

// Create client
router.post('/', createClient);

// Update client
router.put('/:id', updateClient);
router.put('/:id/contact-email', requireActiveStatus, putClientContactEmail);
router.put('/:id/guardian-contact', updateClientGuardianContact);

// Graduate client type (school -> learning -> clinical)
router.post('/:id/client-type', graduateClientType);
router.get('/:id/program-participation', requireActiveStatus, getClientPrograms);
router.get('/:id/chart-types', requireActiveStatus, getClientChartTypes);
router.put('/:id/chart-types', requireActiveStatus, putClientChartTypes);

// Unarchive client (admin/staff/support/super_admin)
router.post('/:id/unarchive', unarchiveClient);

// Terminate client (support staff or assigned provider; requires termination_reason)
router.get('/:id/termination-notes/:noteId', getClientTerminationWorkflowNote);
router.get('/:id/termination-workflow/:workflowId/note', getClientTerminationWorkflowNote);
router.get('/:id/termination-workflow', getClientTerminationWorkflow);
router.post('/:id/termination-workflow', postClientTerminationWorkflow);
router.get('/:id/termination-providers', getClientTerminationProviders);
router.get('/:id/enrollment-followup', getEnrollmentFollowup);
router.post('/:id/enrollment-followup/preview', previewEnrollmentFollowup);
router.post('/:id/enrollment-followup', postEnrollmentFollowup);
router.post('/:id/reopen-enrollment', reopenClientEnrollment);
router.post('/:id/reactivate', reactivateClient);
router.get('/:id/closure-review', getClientClosureReview);
router.post('/:id/inactive', markClientInactive);
router.post('/:id/terminate', terminateClient);

// Update client status
router.put('/:id/status', updateClientStatus);

// Documentation Hub: promote to current after chart setup (demographics + intake + plan + diagnosis)
router.post('/:id/note-aid-setup-complete', postNoteAidSetupComplete);

// Assign provider
router.put('/:id/provider', assignProvider);

// Get status history
router.get('/:id/history', getClientHistory);

// Get paperwork/document history (agency-only)
router.get('/:id/paperwork-history', getClientPaperworkHistory);

// Guardian waiver audit (admin/backoffice)
router.get('/:id/guardian-waiver-audit', requireBackofficeAdmin, getClientGuardianWaiverAudit);

// Create paperwork/document history entry (agency-only)
router.post('/:id/paperwork-history', createClientPaperworkHistory);

// Document status checklist (Needed/Received)
router.get('/:id/document-status', getClientDocumentStatus);
router.put('/:id/document-status', updateClientDocumentStatus);

// Access log (admin/support)
router.get('/:id/access-log', getClientAccessLog);

// Communications history (emails + SMS sent on behalf of / about this client,
// including messages addressed to linked guardians).
router.get('/:id/communications/conversations/:conversationId/attachments/:attachmentId', downloadClientConversationAttachment);
router.get('/:id/communications', listClientCommunications);
router.put('/:id/reminder-email-preference',saveStaffReminderEmailPreference);
router.get('/:id/school-absence-history', listSchoolAbsenceHistory);
router.get('/:id/communications/export', exportClientCommunications);
router.get('/:id/communications/conversations/:conversationId', getClientEmailConversation);
router.get('/:id/notification-history', listClientNotificationHistory);
router.get('/:id/secure-messages', listClientSecureMessages);
router.get('/:id/secure-messages/:messageId', getClientSecureMessage);
router.get('/:id/communications/email/:commId/body', getClientCommunicationBody);
router.get('/:id/sms-audit', listClientSmsAudit);

// Log a profile view (best-effort; called on panel mount)
router.post('/:id/log-view', logClientProfileView);

// Clinical responses from intake (provider/admin)
router.get('/:id/clinical-responses', excludeSupportClinicalContent, getClientClinicalResponses);
router.put('/:id/clinical-responses', excludeSupportClinicalContent, updateClientClinicalResponses);

// Insurance card images from intake (provider/admin) — streamed (decrypts if encrypted)
router.get('/:id/care-billing-summary', getClientCareBillingSummary);
router.get('/:id/care-insurance-labels', getClientCareInsuranceLabels);
router.get('/:id/after-hours-self-pay', requireActiveStatus, getClientAfterHoursSelfPay);
router.put('/:id/after-hours-self-pay', requireActiveStatus, saveClientAfterHoursSelfPay);
router.get('/:id/coverage-readiness', getClientCoverageAdmission);
router.get('/:id/payment-setup-followup', previewClientPaymentFollowup);
router.post('/:id/payment-setup-followup', requestClientPaymentFollowup);
router.get('/:id/reminder-text-consent', requireActiveStatus, getStaffReminderConsent);
router.post('/:id/reminder-text-consent', requireActiveStatus, saveStaffReminderConsent);
router.post('/:id/provider-text-consent-request',requireActiveStatus,rateLimit({
  windowMs:60*60*1000,max:3,keyGenerator:req=>`${req.user.id}:${Number(req.params.id)}`,
  message:{error:{message:'The request limit for this client was reached. Check email history before sending again.'}}
}),sendStaffProviderTextConsentRequest);
router.get('/:id/account-support', requireActiveStatus, getClientAccountSupport);
router.get('/:id/operational-status', requireActiveStatus, getClientOperationalStatus);
router.get('/:id/account-support/insurance', requireActiveStatus, getSupportClientInsurance);
router.put('/:id/account-support/insurance', requireActiveStatus, saveSupportClientInsurance);
router.get('/:id/insurance-card', requireActiveStatus, getClientInsuranceCard);

// Demographics from profile + latest intake (backfills legacy data)
router.get('/:id/demographics', getClientDemographics);
router.get('/:id/demographic-updates', guardianDemographics.staffRead);
router.post('/:id/demographic-updates/:requestId/review', guardianDemographics.review);
router.post('/:id/demographics/parse', parseClientDemographicsImport);
router.post('/:id/demographics/import', importClientDemographics);
router.get('/:id/chart-setup', getClientChartSetup);
router.get('/:id/chart-import/medical-history',requireActiveStatus,requireClinicalStaffSecurity,chartHistoryAccess,listClientChartHistory);
router.post('/:id/chart-import/medical-history',requireActiveStatus,requireClinicalStaffSecurity,chartHistoryAccess,receiveClientDocument,uploadClientChartHistory);
router.get('/:id/chart-import/medical-history/:documentId/view',requireActiveStatus,requireClinicalStaffSecurity,chartHistoryAccess,viewClientChartHistory);
router.post('/:id/chart-import/medical-history/:documentId/check',requireActiveStatus,requireClinicalStaffSecurity,chartHistoryAccess,checkClientChartHistory);
router.get('/:id/chart-import/drafts/:section', requireActiveStatus, getChartImportDraft);
router.get('/:id/chart-import/drafts', requireActiveStatus, getChartImportDrafts);
router.post('/:id/chart-import/merge',requireActiveStatus,mergeClientRecordsImport);
router.post('/:id/chart-import/school-setup',requireActiveStatus,setupClientImportSchool);
router.post('/:id/chart-import/start', requireActiveStatus, startChartRecordsImport);
router.post('/:id/chart-import/complete', requireActiveStatus, finishChartRecordsImport);
router.put('/:id/chart-import/drafts/:section', requireActiveStatus, saveChartImportDraft);
router.post('/:id/chart-import/sections/:section', requireActiveStatus, importChartSection);
router.get('/:id/chart-import/records', requireActiveStatus, getChartSupplementaryRecords);
router.get('/:id/chart-import/responsible-billing-contact',requireActiveStatus,reviewImportedBillingContact);
router.put('/:id/chart-import/responsible-billing-contact',requireActiveStatus,reviewImportedBillingContact);
router.get('/:id/chart-import/contacts/preview', requireActiveStatus, reviewChartImportContacts);
router.post('/:id/chart-import/contacts/preview', requireActiveStatus, reviewChartImportContacts);
router.post('/:id/chart-import/contacts/:affiliationId/portal-account',requireActiveStatus,prepareChartContactGuardian);
router.get('/:id/chart-import/payer-readiness', requireActiveStatus, getClientPayerReadiness);
router.post('/:id/chart-import/payer-automation', requireActiveStatus, automateClientPayers);
router.post('/:id/chart-import/payer-search', requireActiveStatus, searchClientPayers);
router.post('/:id/chart-import/payer-link', requireActiveStatus, linkClientPayer);

// Copy-ready chart blocks (demographics + scrubbed clinical text)
router.get('/:id/records-copy-blocks', getClientRecordsCopyBlocks);

// Single admin note (internal-only; shown on Overview)
router.get('/:id/admin-note', getClientAdminNote);
router.put('/:id/admin-note', upsertClientAdminNote);

// Client identifier code (6-digit, permanent)
router.put('/:id/identifier-code', setClientIdentifierCode);
router.post('/:id/identifier-code/generate', generateClientIdentifierCode);

// Staff client alerts (messages window). School staff, guardians, and clients are rejected.
router.get('/:id/client-alerts', listClientAlertsHandler);
router.post('/:id/client-alerts', createClientAlertHandler);
router.get('/:id/client-alerts/pending', listPendingClientAlertsHandler);
router.post('/:id/client-alerts/:alertId/dismiss', dismissClientAlertHandler);

// Get notes
router.get('/:id/notes', getClientNotes);

// Create note
router.post('/:id/notes', createClientNote);

// Daily notes (per-day, program-scoped)
router.get('/:id/daily-notes', getClientDailyNotes);
router.post('/:id/daily-notes', upsertClientDailyNote);

// Mark notes read (per-user)
router.post('/:id/notes/read', markClientNotesRead);

// Compliance checklist (provider/admin/staff)
router.put('/:id/compliance-checklist', updateClientComplianceChecklist);

// Role-based lifecycle Actions (agency intake, spring/fall, confirm services)
router.get('/:id/agency-intake', getClientAgencyIntake);
router.put('/:id/agency-intake', putClientAgencyIntake);
router.get('/:id/year-disposition', getClientYearDisposition);
router.get('/:id/lifecycle-history', getClientLifecycleHistoryHandler);
router.put('/:id/spring-update', putClientSpringUpdate);
router.put('/:id/fall-confirmation', putClientFallConfirmation);
router.put('/:id/fall-reassignment', putClientFallReassignment);
router.put('/:id/waitlist-resolution', putClientWaitlistResolution);
router.put('/:id/agency-clearance', putClientAgencyClearance);
router.put('/:id/roi-followup', putClientRoiFollowup);
router.post('/:id/confirm-services-started', postConfirmServicesStarted);

// New Client Onboarding checklist
router.get('/:id/onboarding-checklist', getOnboardingChecklist);
router.put('/:id/onboarding-docs', putOnboardingDocs);
router.post('/:id/onboarding/mark-packet-signature', postMarkPacketSignature);
router.get('/:id/paper-packet-documents', listPaperPacketDocuments);
router.get('/:id/paper-packet-processing', getPaperProcessing);
router.get('/:id/paper-packet-processing/documents/:docId/view', viewPaperProcessingDocument);
router.post('/:id/paper-packet-processing/documents/:docId/check', checkPaperProcessingDocument);
router.post('/:id/paper-packet-processing/documents/:docId/classification', postSchoolDocumentClassification);
router.put('/:id/paper-packet-processing', putPaperProcessing);
router.post('/:id/paper-packet-processing/complete', postPaperProcessing);
router.post('/:id/paper-packet-processing/claim', claimPaperProcessing);
router.post('/:id/paper-packet-processing/release', releasePaperProcessing);
router.get('/:id/paper-packet-processing/duplicates', getPaperProcessingDuplicates);
router.post('/:id/paper-packet-processing/followup', postPaperProcessingFollowUp);
router.post('/:id/paper-packet-processing/override', postPaperProcessingOverride);
router.get('/:id/paper-packet-processing/history', getPaperProcessingHistory);
router.post('/:id/onboarding/waive-new-packet', postWaiveNewPacketFlag);
router.post('/:id/onboarding/acknowledge-roi-staff', postAcknowledgeRoiStaff);
router.put('/:id/onboarding/roi-expiration', putOnboardingRoiExpiration);
router.post('/:id/onboarding/complete-staff', postCompleteStaffOnboarding);
router.get('/:id/paper-packet-documents', listPaperPacketDocuments);
router.get('/:id/paper-packet-processing', getPaperProcessing);
router.get('/:id/paper-packet-processing/documents/:docId/view', viewPaperProcessingDocument);
router.post('/:id/paper-packet-processing/documents/:docId/check', checkPaperProcessingDocument);
router.put('/:id/paper-packet-processing', putPaperProcessing);
router.post('/:id/paper-packet-processing/complete', postPaperProcessing);

// Intake note pipeline (90791 / H0031 AI-assisted drafting)
router.get('/:id/intake-note/:draftId/amendments', excludeSupportClinicalContent, intakeSectionAmendments);
router.post('/:id/intake-note/:draftId/amendments', excludeSupportClinicalContent, intakeSectionAmendments);
router.post('/:id/intake-note/:draftId/amendments/:amendmentId/approve', excludeSupportClinicalContent, intakeSectionAmendments);
router.delete('/:id/intake-note/:draftId', excludeSupportClinicalContent, removeImportedClientIntakeNote);
router.get('/:id/intake-note', excludeSupportClinicalContent, getClientIntakeNote);
router.post('/:id/intake-note/generate', excludeSupportClinicalContent, generateClientIntakeNote);
router.post('/:id/intake-note/import-preview', excludeSupportClinicalContent, intakeSourceHandler(false));
router.post('/:id/intake-note/import-reviewed', excludeSupportClinicalContent, intakeSourceHandler(true));
router.post('/:id/intake-note/import', excludeSupportClinicalContent, importClientIntakeNote);
router.post('/:id/intake-note/evaluate-diagnosis', excludeSupportClinicalContent, evaluateIntakeDiagnosisJustification);
router.patch('/:id/intake-note/:draftId/sections', excludeSupportClinicalContent, updateClientIntakeNoteSections);
router.post('/:id/intake-note/:draftId/diagnosis-repair', excludeSupportClinicalContent, importedIntakeDiagnosisRepair);
router.post('/:id/intake-note/:draftId/diagnosis', excludeSupportClinicalContent, confirmClientIntakeDiagnosis);
router.post('/:id/intake-note/:draftId/regenerate', excludeSupportClinicalContent, regenerateClientIntakeNote);
router.post('/:id/intake-note/:draftId/finalize', excludeSupportClinicalContent, finalizeClientIntakeNote);

// Smart Disclosure status / require re-sign
router.get('/:id/disclosure', getClientDisclosure);
router.post('/:id/disclosure/require', requireClientDisclosure);

// Multi-org affiliations (admin/staff/support/super_admin)
router.get('/:id/affiliations', listClientAffiliations);
router.post('/:id/affiliations', upsertClientAffiliation);
router.delete('/:id/affiliations/:organizationId', removeClientAffiliation);

// Multi-agency affiliations (admin/staff/support/super_admin)
router.get('/:id/service-enrollments', serviceEnrollments.list);
router.get('/:id/reenrollment/options', requireActiveStatus, serviceEnrollments.reenrollmentOptions);
router.post('/:id/reenrollment', requireActiveStatus, serviceEnrollments.sendReenrollment);
router.post('/:id/service-enrollments', serviceEnrollments.save);
router.patch('/:id/service-enrollments/:serviceId/status', serviceEnrollments.status);
router.get('/:id/service-enrollments/:serviceId/return-requests', serviceEnrollments.returns);
router.post('/:id/service-enrollments/:serviceId/return-requests/:requestId/review', serviceEnrollments.reviewReturn);
router.delete('/:id/service-enrollments/:serviceId', serviceEnrollments.archive);
router.get('/:id/agency-affiliations', listClientAgencyAffiliations);
router.post('/:id/agency-affiliations', upsertClientAgencyAffiliation);
router.delete('/:id/agency-affiliations/:agencyId', removeClientAgencyAffiliation);

// Multi-provider assignments (admin/staff/support/super_admin)
router.get('/:id/provider-assignments', listClientProviderAssignments);
router.get('/:id/event-assignments', listClientEventAssignments);
router.get('/:id/event-registration-switch-options', listClientEventRegistrationSwitchOptions);
router.post('/:id/switch-event-registration', switchClientEventRegistrationHandler);
router.post('/:id/provider-assignments', upsertClientProviderAssignment);
router.delete('/:id/provider-assignments/:assignmentId', removeClientProviderAssignment);

// Guardians (admin or supervisor with client access can view; only admin can create/update/delete)
router.get('/:id/guardians', requireGuardianListAccess, listClientGuardians);
router.get('/:id/school-roi-access', listClientSchoolRoiAccess);
router.get('/:id/school-roi-documents/:documentId/view', viewClientSignedSchoolRoi);
router.put('/:id/school-roi-access/:schoolStaffUserId', updateClientSchoolRoiAccess);
router.put('/:id/school-roi-expiration', updateClientSchoolRoiExpiration);
router.put('/:id/school-roi-signing-config', updateClientSchoolRoiSigningConfig);
router.post('/:id/school-roi-signing-link', issueClientSchoolRoiSigningLink);
router.post('/:id/school-roi-signing-link/copied', trackClientSchoolRoiSigningLinkCopied);
router.post('/:id/school-roi-signing-text', sendClientSchoolRoiSigningText);
router.post('/:id/school-roi-signing-email', sendClientSchoolRoiSigningEmail);
router.get('/:id/renewals', requireBackofficeAdmin, listClientRenewals);
router.post('/:id/updates/items/:itemId/remind', requireBackofficeAdmin, remindAssignment);
router.post('/:id/updates/packages', requireBackofficeAdmin, (req,res,next)=>req.body?.foundationKeys?.length ? requireClinicalStaffSecurity(req,res,next) : next(), createAssignmentPackage);
router.get('/:id/updates/preview/:kind/:key', requireBackofficeAdmin, requireClinicalStaffSecurity, previewUpdateItem);
router.post('/:id/updates/smart-form', requireBackofficeAdmin, requireClinicalStaffSecurity, assignSmartUpdateItem);
router.get('/:id/updates/catalog', requireBackofficeAdmin, getClientUpdateCatalog);
router.get('/:id/updates', requireBackofficeAdmin, listClientUpdates);
router.post('/:id/updates', requireBackofficeAdmin, createClientUpdate);
router.post('/:id/updates/:requestId/send', requireBackofficeAdmin, sendClientUpdate);
router.post('/:id/renewals/preview', requireBackofficeAdmin, previewClientRenewal);
router.post('/:id/renewals', requireBackofficeAdmin, createClientRenewal);
router.post('/:id/renewals/:renewalId/send', requireBackofficeAdmin, sendClientRenewal);
router.post(
  '/:id/guardians',
  requireBackofficeAdmin,
  [
    body('email').isString().isLength({ min: 3, max: 255 }),
    body('firstName').isString().isLength({ min: 1, max: 255 }),
    body('lastName').isString().isLength({ min: 1, max: 255 }),
    body('relationshipType').optional().isIn(['self', 'guardian', 'proxy']),
    body('relationshipTitle').optional().isString().isLength({ min: 1, max: 100 }),
    body('accessEnabled').optional(),
    body('permissionsJson').optional()
  ],
  upsertClientGuardian
);
router.post('/:id/guardians/:guardianUserId/restore', requireBackofficeAdmin, restoreClientGuardian);
router.patch('/:id/guardians/:guardianUserId', requireBackofficeAdmin, updateClientGuardian);
// Older guardian contact editors submit PUT; keep the same authorization and handler.
router.put('/:id/guardians/:guardianUserId', requireBackofficeAdmin, updateClientGuardian);
router.delete('/:id/guardians/:guardianUserId', requireBackofficeAdmin, removeClientGuardian);

// Affiliated contacts (reminder recipients without portal access)
router.get('/:id/contacts', listClientAffiliatedContacts);
router.post('/:id/contacts', createClientAffiliatedContact);
router.patch('/:id/contacts/:affiliationId', patchClientAffiliatedContact);
router.delete('/:id/contacts/:affiliationId', deleteClientAffiliatedContact);
router.post('/:id/contacts/:affiliationId/sms-invitation', inviteClientAffiliatedContactSms);
router.post('/:id/contacts/:affiliationId/guardian-invitation', inviteClientAffiliatedContactGuardian);

router.post('/bulk/delete-preview', requireBackofficeAdmin, getBulkClientsDeletePreviewHandler);
router.post('/bulk/delete-dev-fill', requireBackofficeAdmin, bulkDeleteDevFillClients);

// Permanently delete or compliance-archive a client (admin only)
router.get('/:id/delete-preview', requireBackofficeAdmin, getClientDeletePreviewHandler);
router.delete('/:id', requireBackofficeAdmin, deleteClient);

export default router;
