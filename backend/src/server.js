import collectiveContactReferralRoutes from './routes/collectiveContactReferral.routes.js';
import secureReferralRoutes,{secureReferralBodyParser} from './routes/secureReferral.routes.js';
import {createClientTerminationWorkerTick} from './services/clientTerminationWorkerTick.js';
import { clinicalImportedPlanFrequencyReadiness, clinicalTreatmentObjectiveDateReadiness } from './services/clinicalImportedPlanFrequencySchema.service.js';
import {schedulingDraftStorageReadiness} from './services/schedulingDraftReadiness.service.js';
import {clinicalDraftDurabilityReadiness} from './services/clinicalDraftDurabilityReadiness.service.js';
import addressAutocompleteRoutes from './routes/addressAutocomplete.routes.js';
import { logAgencyScopeDenial } from './utils/agencyScopeDenial.js';
import { publicErrorMessage } from './utils/publicErrorMessage.js';
import meetingDialInWebhookRoutes from './routes/meetingDialInWebhook.routes.js';
import { attachMeetingDialInAudio } from './services/meetingDialInTranscription.service.js';
import { publicRouter as publicMeetingReservationRoutes, staffRouter as meetingReservationRoutes } from './routes/meetingReservations.routes.js';
import clientSupportRoutes from './routes/clientSupport.routes.js';
import dependentPortalRoutes from './routes/dependentPortal.routes.js';
import publicAppointmentResponseRoutes from './routes/publicAppointmentResponse.routes.js';
import publicCancellationReceiptRoutes from './routes/publicCancellationReceipt.routes.js';
import publicSchoolSessionEmailPreferencesRoutes from './routes/publicSchoolSessionEmailPreferences.routes.js';
import publicFamilyNotificationsRoutes from './routes/publicFamilyNotifications.routes.js';
import publicPortalTransitionTextsRoutes from './routes/publicPortalTransitionTexts.routes.js';
import publicExchangePreferencesRoutes from './routes/publicExchangePreferences.routes.js';
import { publicRouter as publicSchoolVisitRoutes, staffRouter as schoolVisitRoutes } from './routes/schoolVisit.routes.js';
import { recordsError } from './services/recordsRequests/errors.js';
import clinicalVideoCallbackRoutes, { clinicalVideoCallbackPaths } from './routes/clinicalVideoCallback.routes.js';
import clinicalSessionSecurityRoutes from './routes/clinicalSessionSecurity.routes.js';
import officeLobbyRoutes from './routes/officeLobby.routes.js';
import officeKioskAccessRoutes from './routes/officeKioskAccess.routes.js';
import officeArrivalPublicRoutes from './routes/officeArrivalPublic.routes.js';
import auricwellRecordsRoutes from './routes/auricwellRecords.routes.js';
import auricwellPreviewRoutes from './routes/auricwellPreview.routes.js';
import portalAdminRoutes from './routes/portalAdmin.routes.js';
import { auricwellPreviewBoundary } from './middleware/auricwellPreview.middleware.js';
import { protectTaxIdResponses } from './utils/privateTaxId.js';
import meetingCalendarRoutes from './routes/meetingCalendar.routes.js';
import faxIntakeRoutes from './routes/faxIntake.routes.js';
import clientReferralLinksRoutes from './routes/clientReferralLinks.routes.js';
import {publicRouter as publicWebsiteChatRoutes,staffRouter as websiteChatStaffRoutes} from './routes/publicWebsiteChat.routes.js';
import {redactPrivateBillingUrl} from './utils/sanitizeRequest.js';
import { safeFamilySharingErrorDetails } from './utils/safeFamilySharingErrorDetails.js';
import familyLedgerRoutes from './routes/familyLedger.routes.js';
import guestInvoiceRoutes from './routes/guestInvoice.routes.js';
import portalMigrationRoutes from './routes/portalMigration.routes.js';
import familyCostEstimatesRoutes from './routes/familyCostEstimates.routes.js';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import path from 'path';
import { fileURLToPath } from 'url';
import config from './config/config.js';
import requestLoggingMiddleware from './middleware/requestLogging.middleware.js';
import { installPerfOutboundNetworkGuard } from './utils/perfIsolation.js';
import { createPerfInstrumentationMiddleware, isPerfInstrumentationEnabled, perfCollector } from './middleware/perfInstrumentation.js';
import { createRequestPerfMiddleware } from './utils/requestPerf.js';
installPerfOutboundNetworkGuard();
import {openMobileMainApp} from './services/mobile/mainHandoff.service.js';
import securityEvidenceMiddleware from './middleware/securityEvidence.middleware.js';
import { requireSecurityReadiness } from './services/securityEvidence.service.js';
import securityEvidenceRoutes from './routes/securityEvidence.routes.js';
import { assistantGlobalBoundary } from './middleware/assistantBoundary.middleware.js';
import { assistantWorkRouter, assistantAccountsRouter, assistantReviewsRouter } from './routes/assistantTeams.routes.js';
import { qaAuditorGlobalBoundary } from './middleware/qaAuditorBoundary.middleware.js';
import qaAuditorAccountsRoutes from './routes/qaAuditorAccounts.routes.js';
import privacyReviewRoutes from './routes/privacyReview.routes.js';
import accountSecurityRoutes from './routes/accountSecurity.routes.js';
import { accessDebugMiddleware } from './middleware/accessDebug.middleware.js';
import authRoutes from './routes/auth.routes.js';
import employmentNoticeRoutes from './routes/employmentNotice.routes.js';
import codexAssistantMailRoutes from './routes/codexAssistantMail.routes.js';
import codexAssistantPayrollRoutes from './routes/codexAssistantPayroll.routes.js';
import { issueSignInNoticeKey, NOTICE_REQUIRED } from './services/employmentNotice.service.js';
import { verifyClubManagerEmail } from './controllers/auth.controller.js';
import { listClubs } from './controllers/summitStats.controller.js';
import userRoutes from './routes/user.routes.js';
import moduleRoutes from './routes/module.routes.js';
import progressRoutes from './routes/progress.routes.js';
import contentRoutes from './routes/content.routes.js';
import quizRoutes from './routes/quiz.routes.js';
import trainingContentLibraryRoutes from './routes/trainingContentLibrary.routes.js';
import howToVideosRoutes from './routes/howToVideos.routes.js';
import quizQuestionBankRoutes from './routes/quizQuestionBank.routes.js';
import courseTemplateRoutes from './routes/courseTemplate.routes.js';
import trainingMediaLibraryRoutes from './routes/trainingMediaLibrary.routes.js';
import trainingSavedRoutes from './routes/trainingSaved.routes.js';
import libraryRoutes from './routes/library.routes.js';
import enrollmentFoundationsRoutes from './routes/enrollmentFoundations.routes.js';
import enrollmentPortalRoutes from './routes/enrollmentPortal.routes.js';
import documentAnalyticsRoutes from './routes/documentAnalytics.routes.js';
import signatureRoutes from './routes/signature.routes.js';
import agencyRoutes from './routes/agency.routes.js';
import trackRoutes from './routes/track.routes.js';
import acknowledgmentRoutes from './routes/acknowledgment.routes.js';
import agencyDashboardRoutes from './routes/agencyDashboard.routes.js';
import adminActionsRoutes from './routes/adminActions.routes.js';
import taskRoutes from './routes/task.routes.js';
import documentTemplateRoutes from './routes/documentTemplate.routes.js';
import letterheadTemplateRoutes from './routes/letterheadTemplate.routes.js';
import documentSigningRoutes from './routes/documentSigning.routes.js';
import documentAcknowledgmentRoutes from './routes/documentAcknowledgment.routes.js';
import userDocumentRoutes from './routes/userDocument.routes.js';
import userSpecificDocumentRoutes from './routes/userSpecificDocument.routes.js';
import userComplianceDocumentRoutes from './routes/userComplianceDocument.routes.js';
import accountTypeRoutes from './routes/accountType.routes.js';
import userAccountRoutes from './routes/userAccount.routes.js';
import userInfoFieldDefinitionRoutes from './routes/userInfoFieldDefinition.routes.js';
import userInfoValueRoutes from './routes/userInfoValue.routes.js';
import userInfoCategoryRoutes from './routes/userInfoCategory.routes.js';
import customChecklistItemRoutes from './routes/customChecklistItem.routes.js';
import userChecklistAssignmentRoutes from './routes/userChecklistAssignment.routes.js';
import momentumStickiesRoutes from './routes/momentumStickies.routes.js';
import momentumChatRoutes from './routes/momentumChat.routes.js';
import taskListsRoutes from './routes/taskLists.routes.js';
import meetingAgendasRoutes from './routes/meetingAgendas.routes.js';
import approvedEmployeeRoutes from './routes/approvedEmployee.routes.js';
import publicTrainingRoutes from './routes/publicTraining.routes.js';
import agencyOnDemandTrainingRoutes from './routes/agencyOnDemandTraining.routes.js';
import certificateRoutes from './routes/certificate.routes.js';
import iconRoutes from './routes/icon.routes.js';
import logoRoutes from './routes/logo.routes.js';
import iconTemplateRoutes from './routes/iconTemplate.routes.js';
import platformBrandingRoutes from './routes/platformBranding.routes.js';
import platformRetentionSettingsRoutes from './routes/platformRetentionSettings.routes.js';
import onboardingPackageRoutes from './routes/onboardingPackage.routes.js';
import notificationRoutes from './routes/notification.routes.js';
import emailTemplateRoutes from './routes/emailTemplate.routes.js';
import emailSettingsRoutes from './routes/emailSettings.routes.js';
import emailSenderIdentityRoutes from './routes/emailSenderIdentity.routes.js';
import notificationTriggerAdminRoutes from './routes/notificationTriggerAdmin.routes.js';
import userCommunicationRoutes from './routes/userCommunication.routes.js';
import userAdminDocsRoutes from './routes/userAdminDocs.routes.js';
import brandingTemplateRoutes from './routes/brandingTemplate.routes.js';
import fontRoutes from './routes/font.routes.js';
import activityLogRoutes from './routes/activityLog.routes.js';
import userNavRoutes from './routes/userNav.routes.js';
import supervisorAssignmentRoutes from './routes/supervisorAssignment.routes.js';
import supervisionSessionsRoutes from './routes/supervisionSessions.routes.js';
import teamMeetingsRoutes from './routes/teamMeetings.routes.js';
import agencyCampaignsRoutes from './routes/agencyCampaigns.routes.js';
import healthCheckRoutes from './routes/healthCheck.routes.js';
import qaPaymentsRoutes from './routes/qaPayments.routes.js';
import qaReadinessRoutes from './routes/qaReadiness.routes.js';
import referralUploadRoutes from './routes/referralUpload.routes.js';
import referralOcrRoutes from './routes/referralOcr.routes.js';
import referralPacketDraftRoutes from './routes/referralPacketDraft.routes.js';
import publicIntakeRoutes from './routes/publicIntake.routes.js';
import publicTreatmentPlanAckRoutes from './routes/publicTreatmentPlanAck.routes.js';
import {clinicalDocumentShareRoutes,publicClinicalDocumentShareRoutes,portalClinicalDocumentShareRoutes} from './routes/clinicalDocumentShares.routes.js';
import intakeLinksRoutes from './routes/intakeLinks.routes.js';
import publicTranslationsRoutes from './routes/publicTranslations.routes.js';
import adminTranslationsRoutes from './routes/adminTranslations.routes.js';
import directoryRoutes from './routes/directory.routes.js';
import providerDirectoryRoutes from './routes/providerDirectory.routes.js';
import intakeFieldTemplatesRoutes from './routes/intakeFieldTemplates.routes.js';
import unassignedDocumentsRoutes from './routes/unassignedDocuments.routes.js';
import schoolPortalRoutes from './routes/schoolPortal.routes.js';
import schoolContactPlanRoutes from './routes/schoolContactPlan.routes.js';
import schoolReinitRoutes from './routes/schoolReinit.routes.js';
import clientUpdatesRoutes from './routes/clientUpdates.routes.js';
import publicSchoolReinitRoutes from './routes/publicSchoolReinit.routes.js';
import schoolOnboardingRoutes from './routes/schoolOnboarding.routes.js';
import materialsRequestsRoutes from './routes/materialsRequests.routes.js';
import publicSchoolOnboardingRoutes from './routes/publicSchoolOnboarding.routes.js';
import providerYearUpdateRoutes from './routes/providerYearUpdate.routes.js';
import providerUpdateRoutes from './routes/providerUpdate.routes.js';
import providerActionRoutes from './routes/providerAction.routes.js';
import publicProviderActionRoutes from './routes/publicProviderAction.routes.js';
import publicSecureMessageRoutes from './routes/publicSecureMessage.routes.js';
import publicEmailOptOutRoutes from './routes/publicEmailOptOut.routes.js';
import publicMisdirectedEmailReportRoutes from './routes/publicMisdirectedEmailReport.routes.js';
import publicContactRemindersRoutes from './routes/publicContactReminders.routes.js';
import publicProviderYearUpdateRoutes from './routes/publicProviderYearUpdate.routes.js';
import publicClientRenewalRoutes from './routes/publicClientRenewal.routes.js';
import familyDocumentSessionRoutes, { publicFamilyDocumentRoutes, publicFamilyIntroductionRoutes } from './routes/familyDocumentSession.routes.js';
import publicProviderUpdateRoutes from './routes/publicProviderUpdate.routes.js';
import publicAdminUpdateRoutes from './routes/publicAdminUpdate.routes.js';
import adminUpdateMeRoutes from './routes/adminUpdate.routes.js';
import clientExchangeRoutes from './routes/clientExchange.routes.js';
import officeClientManagementRoutes from './routes/officeClientManagement.routes.js';
import publicOfficeIntakeRoutes from './routes/publicOfficeIntake.routes.js';
import publicUsZipRoutes from './routes/publicUsZip.routes.js';
import publicAdaptiveIntakeRoutes from './routes/publicAdaptiveIntake.routes.js';
import {
  managerRouter as agencyMarketingSplashManagerRoutes,
  portalRouter as agencyMarketingSplashPortalRoutes,
  dashboardRouter as agencyMarketingSplashDashboardRoutes
} from './routes/agencyMarketingSplash.routes.js';
import socialFeedLinksRoutes from './routes/socialFeedLinks.routes.js';
import agencySocialLinksRoutes from './routes/agencySocialLinks.routes.js';
import referralRoutes from './routes/referral.routes.js';
import referralDirectoryRoutes from './routes/referralDirectory.routes.js';
import bulkImportRoutes from './routes/bulkImport.routes.js';
import userPreferencesRoutes from './routes/userPreferences.routes.js';
import officeScheduleRoutes from './routes/officeSchedule.routes.js';
import voiceVideoRoutes from './routes/voiceVideo.routes.js';
import vonageRoutes from './routes/vonage.routes.js';
import notifyreRoutes from './routes/notifyre.routes.js';
import messageRoutes from './routes/message.routes.js';
import smsNumbersRoutes from './routes/smsNumbers.routes.js';
import { publicSmsConsentRouter } from './routes/smsConsent.routes.js';
import { publicCampaignPacketRouter, adminCampaignPacketRouter } from './routes/smsCampaignPacket.routes.js';
import extensionsRoutes from './routes/extensions.routes.js';
import contactsRoutes from './routes/contacts.routes.js';
import presenceRoutes from './routes/presence.routes.js';
import chatRoutes from './routes/chat.routes.js';
import kudosRoutes from './routes/kudos.routes.js';
import kioskRoutes from './routes/kiosk.routes.js';
import emergencyBroadcastRoutes from './routes/emergencyBroadcast.routes.js';
import payrollRoutes from './routes/payroll.routes.js';
import noteworthyRoutes from './routes/noteworthy.routes.js';
import plotlineRoutes from './routes/plotline.routes.js';
import accountabilityRoutes from './routes/accountability.routes.js';
import companyCarRoutes from './routes/companyCar.routes.js';
// Budget routes lazy-loaded to avoid startup lag from @google-cloud/vision
import weatherRoutes from './routes/weather.routes.js';
import receivablesRoutes from './routes/receivables.routes.js';
import psychotherapyComplianceRoutes from './routes/psychotherapyCompliance.routes.js';
import platformRevenueRoutes from './routes/platformRevenue.routes.js';
import billingReportsRoutes from './routes/billingReports.routes.js';
import billingRoutes from './routes/billing.routes.js';
import narrivaReportWorkerRoutes from './routes/narrivaReportWorker.routes.js';
import businessLifecycleRoutes from './routes/businessLifecycle.routes.js';
import executiveReportRoutes from './routes/executiveReport.routes.js';
import clientSettingsRoutes from './routes/clientSettings.routes.js';
import providerSettingsRoutes from './routes/providerSettings.routes.js';
import providerSearchRoutes from './routes/providerSearch.routes.js';
import communicationsRoutes from './routes/communications.routes.js';
import quickViewRoutes from './routes/quickView.routes.js';
import familyRoutes from './routes/family.routes.js';
import calendarSharingRoutes from './routes/calendarSharing.routes.js';
import meetingInvitationsRoutes from './routes/meetingInvitations.routes.js';
import providerImportRoutes from './routes/providerImport.routes.js';
import mboxImportRoutes from './routes/mboxImport.routes.js';
import noteAidRoutes from './routes/noteAid.routes.js';
import trainingBuilderRoutes from './routes/trainingBuilder.routes.js';
import agencyCredentialingRoutes from './routes/agencyCredentialing.routes.js';
import schoolSettingsRoutes from './routes/schoolSettings.routes.js';
import bulkClientUploadRoutes from './routes/bulkClientUpload.routes.js';
import bulkSchoolUploadRoutes from './routes/bulkSchoolUpload.routes.js';
import providerSchedulingRoutes from './routes/providerScheduling.routes.js';
import auricwellAgendaImportRoutes from './routes/auricwellAgendaImport.routes.js';
import schoolAppointmentTransitionRoutes from './routes/schoolAppointmentTransition.routes.js';
import phiDocumentsRoutes from './routes/phiDocuments.routes.js';
import agencySchoolsRoutes from './routes/agencySchools.routes.js';
import agencyDepartmentsRoutes from './routes/agencyDepartments.routes.js';
import clientRoutes from './routes/client.routes.js';
import guardianPortalRoutes from './routes/guardianPortal.routes.js';
import portalActivityWatchesRoutes from './routes/portalActivityWatches.routes.js';
import providerSelfRoutes from './routes/providerSelf.routes.js';
import staffRoutes from './routes/staff.routes.js';
import supportTicketsRoutes from './routes/supportTickets.routes.js';
import supportEmailReviewRoutes from './routes/supportEmailReview.routes.js';
import schoolSupportReplyLibraryRoutes from './routes/schoolSupportReplyLibrary.routes.js';
import orgEscalationsRoutes from './routes/orgEscalations.routes.js';
import plannedOutsRoutes from './routes/plannedOuts.routes.js';
import faqRoutes from './routes/faq.routes.js';
import dashboardRoutes from './routes/dashboard.routes.js';
import schoolCoverageRoutes from './routes/schoolCoverage.routes.js';
import schoolReportsRoutes from './routes/schoolReports.routes.js';
import unfinishedDigitalFormsRoutes from './routes/unfinishedDigitalForms.routes.js';
import officeSettingsRoutes from './routes/officeSettings.routes.js';
import officeSlotActionsRoutes from './routes/officeSlotActions.routes.js';
import officeReviewRoutes from './routes/officeReview.routes.js';
import availabilityRoutes from './routes/availability.routes.js';
import hiringRoutes from './routes/hiring.routes.js';
import rehearsalAccessRoutes from './routes/rehearsalAccess.routes.js';
import contractGeneratorRoutes from './routes/contractGenerator.routes.js';
import employeeEvaluationRoutes from './routes/employeeEvaluation.routes.js';
import outreachHubRoutes from './routes/outreachHub.routes.js';
import employeeRelationsRoutes from './routes/employeeRelations.routes.js';
import lifecycleRoutes from './routes/lifecycle.routes.js';
import gearInventoryRoutes from './routes/gearInventory.routes.js';
import prehirePortalRoutes from './routes/prehirePortal.routes.js';
import agencyPageOverlaysRoutes from './routes/agencyPageOverlays.routes.js';
import researchCandidateRoutes from './routes/researchCandidate.routes.js';
import publicProviderAvailabilityRoutes from './routes/publicProviderAvailability.routes.js';
import publicAgencyServicesRoutes from './routes/publicAgencyServices.routes.js';
import publicUnifiedBookingRoutes from './routes/publicUnifiedBooking.routes.js';
import platformToastAnnouncementsRoutes from './routes/platformToastAnnouncements.routes.js';
import platformSessionNotificationsRoutes from './routes/platformSessionNotifications.routes.js';
import publicSchoolsRoutes from './routes/publicSchools.routes.js';
import schoolCareBridgeRoutes from './routes/schoolCareBridge.routes.js';
import schoolCareBridgePartnersRoutes from './routes/schoolCareBridgePartners.routes.js';
import schoolCareBridgeCommerceRoutes from './routes/schoolCareBridgeCommerce.routes.js';
import publicSchoolReferralRoutes from './routes/publicSchoolReferral.routes.js';
import publicDistrictScheduleRoutes from './routes/publicDistrictSchedule.routes.js';
import publicAgencySupportRoutes from './routes/publicAgencySupport.routes.js';
import publicCareRoutes, {publicCareBodyParser} from './routes/publicCare.routes.js';
import publicSharePreviewRoutes from './routes/publicSharePreview.routes.js';
import skillBuildersProviderHubRoutes from './routes/skillBuildersProviderHub.routes.js';
import publicSkillBuildersRoutes from './routes/publicSkillBuilders.routes.js';
import publicProgramEventKioskRoutes from './routes/publicProgramEventKiosk.routes.js';
import publicSchoolEventsKioskRoutes from './routes/publicSchoolEventsKiosk.routes.js';
import publicHiringReferenceRoutes from './routes/publicHiringReference.routes.js';
import discoverySessionsRoutes from './routes/discoverySessions.routes.js';
import practitionerPackagesRoutes from './routes/practitionerPackages.routes.js';
import practitionerTeamRoutes from './routes/practitionerTeam.routes.js';
import lifeBalanceWheelRoutes from './routes/lifeBalanceWheel.routes.js';
import valuesAlignmentRoutes from './routes/valuesAlignment.routes.js';
import athleteReadinessRoutes from './routes/athleteReadiness.routes.js';
import studentSuccessRoutes from './routes/studentSuccess.routes.js';
import collegeReadinessRoutes from './routes/collegeReadiness.routes.js';
import relationshipHealthRoutes from './routes/relationshipHealth.routes.js';
import teenWellBeingRoutes from './routes/teenWellBeing.routes.js';
import personalFulfillmentRoutes from './routes/personalFulfillment.routes.js';
import digitalWellnessRoutes from './routes/digitalWellness.routes.js';
import mensLifeRoutes from './routes/mensLife.routes.js';
import marriageAlignmentRoutes from './routes/marriageAlignment.routes.js';
import parentingConfidenceRoutes from './routes/parentingConfidence.routes.js';
import burdenPurposeRoutes from './routes/burdenPurpose.routes.js';
import familyFunctioningRoutes from './routes/familyFunctioning.routes.js';
import savageBlueprintRoutes from './routes/savageBlueprint.routes.js';
import rewardRegulationRoutes from './routes/rewardRegulation.routes.js';
import assessmentDeliverablesRoutes from './routes/assessmentDeliverables.routes.js';
import outcomeMeasuresRoutes from './routes/outcomeMeasures.routes.js';
import safetyPlansRoutes from './routes/safetyPlans.routes.js';
import communicationTrackingRoutes from './routes/communicationTracking.routes.js';
import publicMarketingPagesRoutes from './routes/publicMarketingPages.routes.js';
import publicWebsiteAnalyticsRoutes from './routes/publicWebsiteAnalytics.routes.js';
import { rangePublicRouter, rangeAdminRouter } from './routes/mentalRange.routes.js';
import { adminBusinessOnboardingRouter } from './routes/businessOnboarding.routes.js';
import publicMarketingPagesAdminRoutes from './routes/publicMarketingPagesAdmin.routes.js';
import agentsRoutes from './routes/agents.routes.js';
import clinicalNoteGeneratorRoutes from './routes/clinicalNoteGenerator.routes.js';
import narrivaRoutes from './routes/narriva.routes.js';
import sessionRecordingRoutes from './routes/sessionRecording.routes.js';
import complianceCornerRoutes from './routes/complianceCorner.routes.js';
import learningBillingRoutes from './routes/learningBilling.routes.js';
import guardianBillingRoutes from './routes/guardianBilling.routes.js';
import learningProgramClassesRoutes from './routes/learningProgramClasses.routes.js';
import { serveSeasonBanner, serveSeasonLogo } from './controllers/learningProgramClasses.controller.js';
import learningStandardsRoutes from './routes/learningStandards.routes.js';
import learningGoalsRoutes from './routes/learningGoals.routes.js';
import learningProgressRoutes from './routes/learningProgress.routes.js';
import learningAssignmentsRoutes from './routes/learningAssignments.routes.js';
import learningContentGenerationRoutes from './routes/learningContentGeneration.routes.js';
import learningRecommendationsRoutes from './routes/learningRecommendations.routes.js';
import learningClassSessionsRoutes from './routes/learningClassSessions.routes.js';
import tutoringLearningOsRoutes from './routes/tutoringLearningOs.routes.js';
import bookedTutoringRoomRoutes from './routes/bookedTutoringRoom.routes.js';
import tutoringWorkspaceRoutes from './routes/tutoringWorkspace.routes.js';
import clubStoreRoutes from './routes/clubStore.routes.js';
import summitStatsRoutes from './routes/summitStats.routes.js';
import userSafetyRoutes from './routes/userSafety.routes.js';
import stravaRoutes from './routes/strava.routes.js';
import garminRoutes from './routes/garmin.routes.js';
import clinicalDataRoutes from './routes/clinicalData.routes.js';
import financeOperationsRoutes from './routes/financeOperations.routes.js';
import organizationAgreementsRoutes from './routes/organizationAgreements.routes.js';
import publicDonationsRoutes from './routes/publicDonations.routes.js';
import medicalBillingRoutes from './routes/medicalBilling.routes.js';
import claimMdWebhookRoutes from './routes/claimMdWebhook.routes.js';
import tenantServicesRoutes from './routes/tenantServices.routes.js';
import appointmentRoutes from './routes/appointment.routes.js';
import secureSessionCommentsRoutes from './routes/secureSessionComments.routes.js';
import sharedFamilyNoticeRoutes from './routes/sharedFamilyNotice.routes.js';
import providerMyRoomRoutes from './routes/providerMyRoom.routes.js';
import betaFeedbackRoutes from './routes/betaFeedback.routes.js';
import meRoutes from './routes/me.routes.js';
import focusMusicRoutes from './routes/focusMusic.routes.js';
import focusQuotesRoutes from './routes/focusQuotes.routes.js';
import taskTypesRoutes from './routes/taskTypes.routes.js';
import taskActionItemsRoutes from './routes/taskActionItems.routes.js';
import taskProjectsRoutes from './routes/taskProjects.routes.js';
import scheduleBlockAssignmentsRoutes from './routes/scheduleBlockAssignments.routes.js';
import scheduleHoldReasonsRoutes from './routes/scheduleHoldReasons.routes.js';
import gameProgressRoutes from './routes/gameProgress.routes.js';
import counselingSessionsRoutes from './routes/counselingSessions.routes.js';
import billingPolicyRoutes from './routes/billingPolicy.routes.js';
import companyEventClientsRoutes from './routes/companyEventClients.routes.js';
import companyEventStaffingRoutes from './routes/companyEventStaffing.routes.js';
import companyEventsPublicRoutes from './routes/companyEventsPublic.routes.js';
import companyEventParticipationRoutes from './routes/companyEventParticipation.routes.js';
import childcareRoutes from './routes/childcare.routes.js';
import surveyRoutes from './routes/survey.routes.js';
import { employeeRouter as facilitatorAvailabilityEmployeeRoutes, adminRouter as facilitatorAvailabilityAdminRoutes } from './routes/facilitatorAvailability.routes.js';
import stripeWebhookRoutes from './routes/stripeWebhook.routes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Direct npm start/dev must satisfy the same security gate as Cloud Run.
// Keep this before app creation, listening, and the scheduled maintenance jobs.
await requireSecurityReadiness();

const app = express();

// Trust proxy for accurate IP addresses (important for production behind load balancers/proxies)
// This allows req.ip to use X-Forwarded-For header
// Set to 1 to trust only the first hop (Google Cloud Load Balancer) - satisfies rate limiter security check
app.set('trust proxy', 1);

// API responses are highly dynamic and user-specific. Disable ETags to prevent 304 responses
// (which can cause XHR clients to receive empty bodies and show stale/empty state).
app.set('etag', false);

// Middleware
// CORS configuration with explicit headers for mobile browser compatibility
// Use a function to always allow localhost:5173 when running locally (port 3000),
// even if NODE_ENV/CORS_ORIGIN are set for production (e.g. after adding Google OAuth)
const corsOriginFn = (origin, callback) => {
  const port = Number(process.env.PORT || config.port) || 3000;
  const isLocalBackend = port === 3000;
  const localOrigins = ['http://localhost:5173', 'http://127.0.0.1:5173'];
  // Native webview origins used by Capacitor/Ionic shells.
  const nativeAppOrigins = ['capacitor://localhost', 'ionic://localhost'];
  const allowed = Array.isArray(config.cors.origin)
    ? [...config.cors.origin]
    : [config.cors.origin];
  allowed.push(...nativeAppOrigins);
  if (isLocalBackend) {
    allowed.push(...localOrigins);
  }
  const allowedSet = new Set(allowed.map((o) => String(o || '').toLowerCase()));
  if (!origin || allowedSet.has(origin.toLowerCase())) {
    callback(null, true);
  } else {
    callback(null, false);
  }
};
app.use(cors({
  origin: corsOriginFn,
  credentials: true,
  // Explicitly set allowed headers for mobile browser compatibility
  allowedHeaders: [
    'X-Directory-Session',
    'Content-Type',
    'Authorization',
    'X-User-Authorization',
    'X-Supervision-Access',
    'X-Team-Meeting-Access',
    'X-Office-Visit',
    'X-Student-Board',
    'X-Calendar-Guest',
    'X-Guest-Invoice-Token',
    'X-Counseling-Access',
    'X-Requested-With',
    'X-Record-Download-Notice',
    'X-Noteworthy-Request',
    'X-Organization-Agreement',
    'X-Agency-Id',
    'X-Quick-View-Session',
    'X-Auricwell-Mobile',
    'X-Auricwell-Family',
    'X-Auricwell-Device',
    'X-Account-Security',
    'X-Account-User-Id'
  ],
  // Explicitly set exposed headers (cookies are automatically exposed)
  exposedHeaders: ['Set-Cookie', 'X-Request-ID', 'X-Evidence-SHA256', 'Content-Disposition', 'X-Message-Channel', 'X-Conversa-Native-Drafts'],
  // Ensure preflight requests work correctly on mobile
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS']
}));
app.use(cookieParser());
app.use('/api', protectTaxIdResponses);

// Stripe webhooks MUST be mounted before express.json() so they receive the raw body.
// Stripe's signature verification requires the exact raw bytes.
// Handles both /api/stripe/webhook (direct) and /api/stripe/connect-webhook (Connect).
app.use('/api/meeting-dial-in/voice', meetingDialInWebhookRoutes);
app.use('/api/stripe', stripeWebhookRoutes);
app.use('/api/claimmd/webhook', claimMdWebhookRoutes);
app.use(clinicalVideoCallbackPaths, securityEvidenceMiddleware, clinicalVideoCallbackRoutes);

// Body-parser limits.
// The default express.json() limit is 100kb, which is not enough for the
// public intake `finalize` payload — it can carry a few MB of multi-client
// responses + signature data when guardians sign for multiple children.
// (Insurance card photos themselves are uploaded out-of-band via the
// multipart `/insurance-card-photos` endpoint, but base64 previews and
// other rich responses can still push the JSON body well past 100kb.)
// 10mb gives plenty of slack for the legitimate intake payload while still
// being far smaller than what a malicious actor could meaningfully exploit.
// Base64 encoding adds a third to email attachments (25 MB maximum).
app.use('/api/notifyre', notifyreRoutes);
app.use('/api/auricwell-sms', (await import('./routes/notifyreWebhook.routes.js')).default);
app.use(['/api/communications/drafts', '/api/quick-view/drafts'], express.json({ limit: '36mb' }));
app.use('/api/noteworthy', express.json({ limit: '128kb' }));
app.use('/api/plotline', express.json({ limit: '64kb' }));
app.use('/api/codex-assistant/mail', express.json({ limit: '24kb' }));
app.use('/api/public/care',publicCareBodyParser);
app.use('/api/public/secure-referrals',secureReferralBodyParser);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Audit metadata before public clinical entry points; never record request bodies.
app.use(createRequestPerfMiddleware());
if (isPerfInstrumentationEnabled()) {
  const [{ default: mainPool }, { default: clinPool }] = await Promise.all([
    import('./config/database.js'),
    import('./config/clinicalDatabase.js')
  ]);
  app.use(createPerfInstrumentationMiddleware({ pool: mainPool, clinicalPool: clinPool }));
}
app.use(securityEvidenceMiddleware);
app.use('/api/employment-notice', employmentNoticeRoutes);
app.use('/api/codex-assistant/mail', codexAssistantMailRoutes);
app.use('/api/codex-assistant/payroll', codexAssistantPayrollRoutes);
app.use(assistantGlobalBoundary);
app.use(qaAuditorGlobalBoundary);
// Preserve the existing preview boundary on every public clinical entry point.
app.use('/api', auricwellPreviewBoundary);
app.use('/api/assistant-work', assistantWorkRouter);
app.use('/api/assistant-accounts', assistantAccountsRouter);
app.use('/api/assistant-reviews', assistantReviewsRouter);
app.use('/api/qa-auditor-accounts', qaAuditorAccountsRoutes);
// Carrier callbacks authenticate with Vonage signatures, not staff login tokens.
// Mount before catch-all API authentication and request-body logging.
app.use('/api/vonage', vonageRoutes);
// Public check-in must precede catch-all authentication and body logging.
app.use('/api/my-room', providerMyRoomRoutes);
// Scheduled Narriva processing uses its own secret, before catch-all staff JWT authentication.
app.use('/api/billing', narrivaReportWorkerRoutes);

// Private unlocked mobile grant stays in the POST body and is scrubbed before logging.
app.post('/api/mobile/open-main', openMobileMainApp);

// Request logging middleware with body sanitization
// Must be after body parsing middleware (express.json, express.urlencoded)
// This ensures req.body is available for sanitization
app.use('/api/auricwell', process.env.AURICWELL_ENABLED === 'true'
  ? (await import('./routes/auricwell.routes.js')).default
  : (_req, res) => res.status(503).json({ error: { message: 'AuricWell is not enabled on this deployment.' } }));
app.use(requestLoggingMiddleware);


// Slow-request timing. Enable with TIMING_DEBUG=1; optionally set TIMING_DEBUG_MS
// to change the threshold (default 300ms). Logs method, path, status, duration and
// response size so slow endpoints and oversized payloads are both visible.
if (process.env.TIMING_DEBUG === '1') {
  const thresholdMs = Number(process.env.TIMING_DEBUG_MS || 300);
  app.use((req, res, next) => {
    const startedAt = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - startedAt) / 1e6;
      if (ms < thresholdMs) return;
      const kb = Number(res.getHeader('content-length') || 0) / 1024;
      console.warn(
        `[timing] ${ms.toFixed(0)}ms ${req.method} ${redactPrivateBillingUrl(req.originalUrl)} ` +
          `status=${res.statusCode}${kb ? ` size=${kb.toFixed(1)}kB` : ''}`
      );
    });
    next();
  });
}

// Prevent caching of API JSON responses (especially important in local dev).
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

app.use('/api/auricwell-preview', auricwellPreviewRoutes);
app.use('/api/portal-admin', portalAdminRoutes);
app.use('/api/auricwell-records', auricwellRecordsRoutes);

// Temporary diagnostics: logs high-signal details for unexpected 403s on key endpoints.
// Enable by setting ACCESS_DEBUG=1 in the environment (Cloud Run).
app.use(accessDebugMiddleware);

// File serving for GCS - redirects to signed URLs
// 
// Why signed URLs instead of proxying:
// 1. Better performance - files served directly from GCS, not through Cloud Run
// 2. Reduced Cloud Run costs - no bandwidth/CPU usage for file serving
// 3. Better scalability - GCS handles file serving, Cloud Run handles API requests
// 4. CDN-friendly - GCS can be fronted by Cloud CDN for global distribution
//
// Note: For public files (icons, fonts), consider making them public in GCS
// and serving directly without signed URLs for even better performance
const uploadsHandler = async (req, res, next) => {
  try {
    const { assertPublicChatAttachmentPathAllowed } = await import('./services/publicChatAttachmentGuard.service.js');
    await assertPublicChatAttachmentPathAllowed(req.path);
  } catch (error) {
    // Deliberately outside the storage catch: authorization failure cannot use
    // the development/local fallback or mint a signed URL.
    res.setHeader('Cache-Control', 'no-store');
    return res.status(error.status || 503).json({ error: { message: 'File unavailable' } });
  }
  // Keep a best-effort resolved storage key so we can fall back to local files in dev.
  let resolvedFilePath = null;
  try {
    const StorageService = (await import('./services/storage.service.js')).default;
    
    // Extract file path from request
    // When route is "/uploads", Express strips "/uploads" from req.path
    // So req.path will be like "/icons/filename.png" or "/logos/filename.png"
    // Files are stored in GCS as "uploads/icons/..." or "uploads/logos/..."
    let filePath = req.path;
    
    // Remove leading slash (GCS paths should not start with /)
    filePath = filePath.replace(/^\//, '');

    // URL-decode the path: req.path retains percent-encoding (e.g. %20 for spaces,
    // %2C for commas) but GCS object keys are stored with literal characters.
    // Without decoding, filenames with spaces or commas will always miss in GCS.
    try {
      filePath = decodeURIComponent(filePath);
    } catch {
      // Keep raw path if it contains malformed percent-sequences
    }
    
    if (!filePath || filePath === '/') {
      return res.status(404).json({ error: { message: 'File not found' } });
    }

    // HIPAA hardening: block sensitive PHI/intake object prefixes from generic /uploads routing.
    // These files must be accessed via dedicated authenticated controllers with audit logging.
    const sensitivePrefixes = ['private-chart-history/', 'private/training/', 'secure-messages/', 'phi-documents/', 'intake_signed/', 'intake_uploads/', 'ticket_attachments/', 'hiring_interview_photos/'];
    const unprefixedFilePath = filePath.replace(/^(?:uploads\/)+/, '');
    if (sensitivePrefixes.some((prefix) => unprefixedFilePath.startsWith(prefix))) {
      return res.status(403).json({ error: { message: 'Access denied for sensitive document path' } });
    }
    
    // Map /uploads/* requests to the correct GCS object keys.
    //
    // Most assets are stored under "uploads/..." in GCS (icons, logos, etc).
    // Fonts are stored under "fonts/..." in GCS (see StorageService.saveFont).
    // Templates may be stored under "templates/..." and other non-uploads prefixes.
    const isDirectPrefix = (p) =>
      p.startsWith('uploads/') ||
      p.startsWith('fonts/') ||
      p.startsWith('templates/') ||
      p.startsWith('signed/');

    if (!isDirectPrefix(filePath)) {
      filePath = `uploads/${filePath}`;
    }

    resolvedFilePath = filePath;

    const tryServeLocal = async (storageKey) => {
      try {
        const fs = (await import('fs/promises')).default;
        const ext = path.extname(storageKey).toLowerCase();
        const contentTypes = {
          '.pdf': 'application/pdf',
          '.mp4': 'video/mp4',
          '.webm': 'video/webm',
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.gif': 'image/gif',
          '.svg': 'image/svg+xml',
          '.webp': 'image/webp',
          '.ico': 'image/x-icon',
          '.woff': 'font/woff',
          '.woff2': 'font/woff2',
          '.ttf': 'font/ttf',
          '.otf': 'font/otf',
          '.eot': 'application/vnd.ms-fontobject'
        };

        // In local dev, files live under backend/uploads/* (no leading "uploads/" prefix).
        let rel = storageKey || '';
        if (rel.startsWith('uploads/')) rel = rel.substring('uploads/'.length);
        // Safety: prevent directory traversal (e.g., /uploads/../../etc/passwd)
        rel = String(rel || '').replace(/\\/g, '/');
        const uploadsRoot = path.resolve(__dirname, '../uploads');
        const candidate = path.resolve(uploadsRoot, rel);
        if (!candidate.startsWith(uploadsRoot + path.sep)) return false;

        const localPath = candidate;
        const buffer = await fs.readFile(localPath);

        res.setHeader('Content-Type', contentTypes[ext] || 'application/octet-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(buffer);
        console.log(`[File Request] Served local file fallback: ${localPath}`);
        return true;
      } catch (e) {
        return false;
      }
    };
    
    console.log(`[File Request] Requested path: ${req.path}, GCS path: ${filePath}`);
    
    // Check if file exists in GCS before generating signed URL
    const bucket = await StorageService.getGCSBucket();
    const file = bucket.file(filePath);
    let [exists] = await file.exists();

    // Backward compatibility:
    // Older deployments stored icons/logos directly under "icons/*" (without the "uploads/" prefix).
    // Our current /uploads handler maps everything to "uploads/*" in GCS, which can cause 404s
    // (and result in "blank" icons due to transparent-image fallback).
    // If the "uploads/*" key doesn't exist, try common legacy keys before failing.
    if (!exists) {
      const fallbackKeys = [];

      // Common historical receipts bug:
      // Some rows stored only the basename (e.g. "reimbursement-...png") and the frontend
      // requested "/uploads/<basename>", but the actual objects live under:
      // - uploads/reimbursements/<basename>
      // - uploads/company_card_expenses/<basename>
      // - uploads/pto_proofs/<basename>
      if (filePath.startsWith('uploads/')) {
        const tail = filePath.substring('uploads/'.length);
        if (tail && !tail.includes('/')) {
          fallbackKeys.push(`uploads/reimbursements/${tail}`);
          fallbackKeys.push(`uploads/company_card_expenses/${tail}`);
          fallbackKeys.push(`uploads/pto_proofs/${tail}`);
        }
      }

      // Strip leading "uploads/" (e.g. uploads/icons/x.svg -> icons/x.svg)
      if (filePath.startsWith('uploads/')) {
        fallbackKeys.push(filePath.substring('uploads/'.length));
      }

      // Explicit legacy icon/logos prefixes (extra safety)
      if (filePath.startsWith('uploads/icons/')) {
        fallbackKeys.push(`icons/${filePath.substring('uploads/icons/'.length)}`);
      }
      if (filePath.startsWith('uploads/logos/')) {
        fallbackKeys.push(`logos/${filePath.substring('uploads/logos/'.length)}`);
      }

      // De-dupe while preserving order
      const seen = new Set();
      const uniqueFallbacks = fallbackKeys.filter((k) => {
        const key = String(k || '').trim();
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      });

      for (const altKey of uniqueFallbacks) {
        try {
          const altFile = bucket.file(altKey);
          const [altExists] = await altFile.exists();
          if (altExists) {
            console.warn(`[File Request] Using legacy GCS key fallback: requested=${filePath} fallback=${altKey}`);
            resolvedFilePath = altKey;
            filePath = altKey;
            exists = true;
            break;
          }
        } catch {
          // ignore and keep trying
        }
      }
    }
    
    if (!exists) {
      // Development fallback: if the file exists on disk, serve it from backend/uploads.
      if (await tryServeLocal(filePath)) {
        return;
      }

      console.error(`[File Request] File not found in GCS: ${filePath}`);
      console.error(`[File Request] Bucket: ${process.env.PTONBOARDFILES || 'not set'}`);
      
      // List first few files in icons/ folder for debugging
      try {
        const [files] = await bucket.getFiles({ prefix: 'icons/', maxResults: 5 });
        console.log(`[File Request] Sample files in GCS icons/ folder: ${files.map(f => f.name).join(', ')}`);
      } catch (listErr) {
        console.error(`[File Request] Error listing GCS files:`, listErr.message);
      }
      
      // For image requests, return a 1x1 transparent PNG instead of JSON
      // This prevents broken image icons in the browser
      if (req.path.match(/\.(png|jpg|jpeg|gif|svg|webp|ico)$/i)) {
        const transparentPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Cache-Control', 'no-cache');
        return res.status(404).send(transparentPng);
      }
      
      return res.status(404).json({ error: { message: 'File not found in storage' } });
    }
    
    // Determine if this is an image or font file that needs CORS headers.
    // In production, we proxy these through backend so they load from the backend origin
    // (avoids frontend Cloud Run 404s and avoids GCS CORS issues on redirects).
    const isImageOrFont = req.path.match(/\.(png|jpg|jpeg|gif|svg|webp|ico|woff|woff2|ttf|otf|eot)$/i);
    
    // In development: always proxy
    // In production: proxy images/fonts (CORS-safe), redirect other file types to signed URLs
    if (config.nodeEnv === 'development' || isImageOrFont) {
      try {
        const [buffer] = await file.download();
        const [metadata] = await file.getMetadata();
        const contentType = metadata.contentType || 'application/octet-stream';
        res.setHeader('Content-Type', contentType);
        res.setHeader('Cache-Control', 'public, max-age=3600');
        
        if (isImageOrFont) {
          res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
          res.setHeader('Access-Control-Allow-Credentials', 'true');
        }
        res.send(buffer);
        console.log(`[File Request] Successfully proxied file: ${filePath} (${contentType})`);
      } catch (proxyError) {
        console.error(`[File Request] Error proxying file: ${filePath}`, proxyError.message);
        // For images, return transparent PNG instead of error
        if (req.path.match(/\.(png|jpg|jpeg|gif|svg|webp|ico)$/i)) {
          const transparentPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
          res.setHeader('Content-Type', 'image/png');
          res.setHeader('Cache-Control', 'no-cache');
          return res.status(404).send(transparentPng);
        }
        throw proxyError;
      }
    } else {
      // For non-image/font files in production, use signed URLs (redirect)
      const signedUrl = await StorageService.getSignedUrl(filePath, 60);
      console.log(`[File Request] Generated signed URL for: ${filePath}`);
      res.redirect(302, signedUrl);
    }
  } catch (error) {
    // In development, return 404 instead of 500 for GCS errors (fonts/files may not be uploaded yet)
    // This allows the app to gracefully fall back to system fonts
    const isDevelopment = config.nodeEnv === 'development';
    const statusCode = isDevelopment ? 404 : 500;
    
    if (isDevelopment) {
      // If GCS isn't configured in dev, try serving from local disk.
      try {
        const raw = String(req.path || '').replace(/^\//, '');
        const isDirectPrefix = (p) =>
          p.startsWith('uploads/') ||
          p.startsWith('fonts/') ||
          p.startsWith('templates/') ||
          p.startsWith('signed/');

        let fallbackKey = resolvedFilePath || raw;
        if (fallbackKey && !isDirectPrefix(fallbackKey)) {
          fallbackKey = `uploads/${fallbackKey}`;
        }

        const fs = (await import('fs/promises')).default;
        let rel = fallbackKey || '';
        if (rel.startsWith('uploads/')) rel = rel.substring('uploads/'.length);
        const localPath = path.join(__dirname, '../uploads', rel);
        const buffer = await fs.readFile(localPath);
        const ext = path.extname(localPath).toLowerCase();
        const contentTypes = {
          '.pdf': 'application/pdf',
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.gif': 'image/gif',
          '.svg': 'image/svg+xml',
          '.webp': 'image/webp',
          '.ico': 'image/x-icon',
          '.woff': 'font/woff',
          '.woff2': 'font/woff2',
          '.ttf': 'font/ttf',
          '.otf': 'font/otf',
          '.eot': 'application/vnd.ms-fontobject'
        };
        res.setHeader('Content-Type', contentTypes[ext] || 'application/octet-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(buffer);
        console.log(`[File Request] Served local file after GCS error (dev): ${localPath}`);
        return;
      } catch (localErr) {
        // Ignore and fall through to existing behavior
      }
      console.warn(`[File Request] GCS access failed in development (file may not exist): ${req.path}`, error.message);
    } else {
      console.error('[File Request] Error generating signed URL for file:', {
        path: req.path,
        error: error.message,
        stack: error.stack
      });
    }
    
    res.status(statusCode).json({ error: { message: 'File not available', details: error.message } });
  }
};

// Serve uploads from both `/uploads/*` and `/api/uploads/*`.
// This matters for single-domain deployments where the backend is path-routed under `/api`
// and `/uploads/*` would otherwise hit the frontend service.
app.use('/uploads', uploadsHandler);
app.use('/api/uploads', uploadsHandler);

// Static HTML/JS/CSS games from git submodule `games/` (repo root relative to backend/src)
const gamesContentRoot = path.resolve(__dirname, '../../games');
app.use(
  '/games-content',
  express.static(gamesContentRoot, {
    etag: true,
    maxAge: 0,
    fallthrough: false
  })
);

// Lightweight health checks for Cloud Run and external probes.
const healthHandler = (_req, res) => {
  res.json({ status: 'ok', phase: 'app', message: 'Server is running' });
};
app.get('/health', healthHandler);
app.get('/healthz', healthHandler);
app.get('/readyz', healthHandler);
if (isPerfInstrumentationEnabled()) {
  const [{ default: mainPool }, { default: clinPool }] = await Promise.all([
    import('./config/database.js'),
    import('./config/clinicalDatabase.js')
  ]);
  app.get('/api/perf/metrics', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({
      ...perfCollector.snapshot(mainPool, clinPool),
      workerLeader: getGlobalWorkerLeaderSnapshot()
    });
  });
  app.post('/api/perf/reset', (_req, res) => {
    perfCollector.reset();
    res.json({ reset: true, at: new Date().toISOString() });
  });
}
app.get('/api/app-version', async (_req, res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.json({ buildId: String(process.env.APP_BUILD_ID || 'dev').trim(), revision: process.env.K_REVISION || null, ready: true,
    clinicalPlanFrequencySchema: clinicalImportedPlanFrequencyReadiness(),
    clinicalTreatmentObjectiveDateSchema: clinicalTreatmentObjectiveDateReadiness(),
    schedulingDraftStorage:await schedulingDraftStorageReadiness(),
    clinicalDraftDurability:clinicalDraftDurabilityReadiness() });
});

// Health check routes (must be before authentication middleware)
// Private rehearsal links authenticate with their limited capability, not a staff account.
app.use('/api/hiring/rehearsal-access', rehearsalAccessRoutes);
app.use('/api/health-check', healthCheckRoutes);
app.use('/api/security-evidence', securityEvidenceRoutes);
app.use('/api/account-security', accountSecurityRoutes);
app.use('/api/clinical-session-security', clinicalSessionSecurityRoutes);
app.use('/api/privacy-review', privacyReviewRoutes);

// Public APIs (no auth). Mount early so they never get blocked by future auth gates.
app.use('/api/sms-numbers', publicSmsConsentRouter);
app.use('/api/sms-numbers', publicCampaignPacketRouter);
app.use('/api/sms-numbers', adminCampaignPacketRouter);
app.use('/api/public/agency-services', publicAgencyServicesRoutes);
app.use('/api/public/unified-booking', publicUnifiedBookingRoutes);
app.use('/api/platform/session-notification-settings', platformSessionNotificationsRoutes);
app.use('/api/platform/toast-announcements', platformToastAnnouncementsRoutes);
app.use('/api/public/provider-availability', publicProviderAvailabilityRoutes);
app.use('/api/public/schools', publicSchoolsRoutes);
app.use('/api/schoolcarebridge', schoolCareBridgeRoutes);
app.use('/api/schoolcarebridge', schoolCareBridgePartnersRoutes);
app.use('/api/schoolcarebridge', schoolCareBridgeCommerceRoutes);
app.use('/api/public/school-referral', publicSchoolReferralRoutes);
app.use('/api/public/district-schedule', publicDistrictScheduleRoutes);
app.use('/api/public/agency-support', publicAgencySupportRoutes);
app.use('/api/public/care', publicCareRoutes);
app.use('/api/public/secure-referrals',secureReferralRoutes);
app.use('/api/contact-referrals',collectiveContactReferralRoutes);
app.use('/api/public/share-preview', publicSharePreviewRoutes);
app.use('/api/public/skill-builders', publicSkillBuildersRoutes);
app.use('/api/public/program-event', publicProgramEventKioskRoutes);
app.use('/api/public/school-events', publicSchoolEventsKioskRoutes);
app.use('/api/public/school-reinit', publicSchoolReinitRoutes);
app.use('/api/public/school-visits', publicSchoolVisitRoutes);
app.use('/api/school-visits', schoolVisitRoutes);
app.use('/api/public/school-onboarding', publicSchoolOnboardingRoutes);
app.use('/api/public/provider-year-update', publicProviderYearUpdateRoutes);
app.use('/api/public/client-renewal', publicClientRenewalRoutes);
app.use('/api/public/guest-invoices', guestInvoiceRoutes);
app.use('/api/public/family-documents', publicFamilyDocumentRoutes);
app.use('/api/public/family-introduction', publicFamilyIntroductionRoutes);
app.use('/api/public/provider-update', publicProviderUpdateRoutes);
app.use('/api/public/provider-action', publicProviderActionRoutes);
app.use('/api/public/secure-message', publicSecureMessageRoutes);
app.use('/api/public/email-opt-out', publicEmailOptOutRoutes);
app.use('/api/public/misdirected-email-report', publicMisdirectedEmailReportRoutes);
app.use('/api/public/contact-reminders', publicContactRemindersRoutes);
app.use('/api/public/appointment-response', publicAppointmentResponseRoutes);
app.use('/api/public/cancellation-receipt', publicCancellationReceiptRoutes);
app.use('/api/public/school-session-emails', publicSchoolSessionEmailPreferencesRoutes);
app.use('/api/public/family-notifications', publicFamilyNotificationsRoutes);
app.use('/api/public/portal-transition-texts', publicPortalTransitionTextsRoutes);
app.use('/api/public/exchange-preferences', publicExchangePreferencesRoutes);
app.use('/api/public/admin-updates', publicAdminUpdateRoutes);
app.use('/api/admin-updates', adminUpdateMeRoutes);
app.use('/api/public/mental-range', rangePublicRouter);
app.use('/api/platform/mental-range', rangeAdminRouter);
app.use('/api/public/marketing-pages', publicMarketingPagesRoutes);
app.use('/api/public/website-chat', publicWebsiteChatRoutes);
app.use('/api/website-chat', websiteChatStaffRoutes);
app.use('/api/website-analytics', publicWebsiteAnalyticsRoutes);
app.use('/api/public/translations', publicTranslationsRoutes);
app.use('/api/public/hiring/reference', publicHiringReferenceRoutes);
app.use('/api/public/office-intake', publicOfficeIntakeRoutes);
app.use('/api/public/us-zip', publicUsZipRoutes);
app.use('/api/public/adaptive-intake', publicAdaptiveIntakeRoutes);
app.use('/api/discovery-sessions', discoverySessionsRoutes);
app.use('/api/practitioner-packages', practitionerPackagesRoutes);
app.use('/api/practitioner-team', practitionerTeamRoutes);
app.use('/api/life-balance', lifeBalanceWheelRoutes);
app.use('/api/values-alignment', valuesAlignmentRoutes);
app.use('/api/athlete-readiness', athleteReadinessRoutes);
app.use('/api/student-success', studentSuccessRoutes);
app.use('/api/college-readiness', collegeReadinessRoutes);
app.use('/api/relationship-health', relationshipHealthRoutes);
app.use('/api/teen-wellbeing', teenWellBeingRoutes);
app.use('/api/personal-fulfillment', personalFulfillmentRoutes);
app.use('/api/digital-wellness', digitalWellnessRoutes);
app.use('/api/mens-life', mensLifeRoutes);
app.use('/api/marriage-alignment', marriageAlignmentRoutes);
app.use('/api/parenting-confidence', parentingConfidenceRoutes);
app.use('/api/burden-purpose', burdenPurposeRoutes);
app.use('/api/family-functioning', familyFunctioningRoutes);
app.use('/api/savage-blueprint', savageBlueprintRoutes);
app.use('/api/reward-regulation', rewardRegulationRoutes);
app.use('/api/assessment-deliverables', assessmentDeliverablesRoutes);
app.use('/api/outcome-measures', outcomeMeasuresRoutes);
app.use('/api/clinical-forms', safetyPlansRoutes);
app.use('/api/safety-plans', safetyPlansRoutes);
app.use('/api/email', communicationTrackingRoutes);
app.use('/api/company-events', companyEventsPublicRoutes);
app.use('/api/me/company-events', companyEventParticipationRoutes);
app.use('/api/childcare', childcareRoutes);

// Club manager email verification (public, no auth) - mount before auth to avoid any auth middleware
app.get('/api/auth/verify-club-manager-email', verifyClubManagerEmail);
app.get('/api/auth/verify-club-manager-email/:token', verifyClubManagerEmail);

// Summit Stats Team Challenge: list clubs (public, no auth) - mount before summit-stats router
app.get('/api/summit-stats/clubs', listClubs);

// API Routes
app.use('/api/provider-directories', providerDirectoryRoutes);
app.use('/api/noteworthy', noteworthyRoutes);
app.use('/api/plotline', plotlineRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/modules', moduleRoutes);
app.use('/api/progress', progressRoutes);
app.use('/api/modules', contentRoutes);
app.use('/api/quizzes', quizRoutes);
app.use('/api/training-content-library', trainingContentLibraryRoutes);
app.use('/api/how-to-videos', howToVideosRoutes);
app.use('/api/quiz-question-banks', quizQuestionBankRoutes);
app.use('/api/course-templates', courseTemplateRoutes);
app.use('/api/training-media', trainingMediaLibraryRoutes);
app.use('/api/training-saved', trainingSavedRoutes);
app.use('/api/library', libraryRoutes);
app.use('/api/enrollment-foundations', enrollmentFoundationsRoutes);
app.use('/api/enrollment-portal', enrollmentPortalRoutes);
app.use('/api/document-analytics', documentAnalyticsRoutes);
app.use('/api/signatures', signatureRoutes);
// Mount agency public routes (resolve, slug, portal, login-theme) FIRST so unauthenticated
// login-page branding requests succeed. agencySchools/agencyDepartments use router.use(authenticate)
// and would 401 all /api/agencies/* requests if mounted before agencyRoutes.
app.use('/api/agencies', agencyRoutes);
app.use('/api/agencies', agencySchoolsRoutes);
app.use('/api/agencies', agencyDepartmentsRoutes);
app.use('/api/agencies', agencyDashboardRoutes);
app.use('/api/agencies', socialFeedLinksRoutes);
app.use('/api/agencies', agencySocialLinksRoutes);
app.use('/api/me', meRoutes);
app.use('/api/focus-music', focusMusicRoutes);
app.use('/api/focus-quotes', focusQuotesRoutes);
app.use('/api/task-types', taskTypesRoutes);
app.use('/api/task-action-items', taskActionItemsRoutes);
app.use('/api/task-projects', taskProjectsRoutes);
app.use('/api/schedule-block-assignments', scheduleBlockAssignmentsRoutes);
app.use('/api/schedule-hold-reasons', scheduleHoldReasonsRoutes);
app.use('/api/games', gameProgressRoutes);
app.use('/api/counseling', counselingSessionsRoutes);
app.use('/api/tracks', trackRoutes);
app.use('/api/training-focuses', trackRoutes); // Alias for new terminology
app.use('/api/acknowledgments', acknowledgmentRoutes);
app.use('/api/admin-actions', adminActionsRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/document-templates', documentTemplateRoutes);
app.use('/api/letterhead-templates', letterheadTemplateRoutes);
app.use('/api/document-signing', documentSigningRoutes);
app.use('/api/document-acknowledgment', documentAcknowledgmentRoutes);
app.use('/api/user-documents', userDocumentRoutes);
app.use('/api/user-specific-documents', userSpecificDocumentRoutes);
app.use('/api/user-compliance-documents', userComplianceDocumentRoutes);
app.use('/api/account-types', accountTypeRoutes);
app.use('/api/users', userAccountRoutes);
app.use('/api/user-info-fields', userInfoFieldDefinitionRoutes);
app.use('/api/user-info-categories', userInfoCategoryRoutes);
app.use('/api', userInfoValueRoutes);
app.use('/api/agencies', agencyCredentialingRoutes);
app.use('/api/custom-checklist-items', customChecklistItemRoutes);
app.use('/api', userChecklistAssignmentRoutes);
app.use('/api', momentumStickiesRoutes);
app.use('/api', momentumChatRoutes);
app.use('/api', taskListsRoutes);
app.use('/api/meeting-agendas', meetingAgendasRoutes);
app.use('/api/approved-employees', approvedEmployeeRoutes);
app.use('/api/on-demand-training', publicTrainingRoutes);
app.use('/api/agency-on-demand-training', agencyOnDemandTrainingRoutes);
app.use('/api/certificates', certificateRoutes);
app.use('/api/icons', iconRoutes);
app.use('/api/logos', logoRoutes);
app.use('/api/icon-templates', iconTemplateRoutes);
app.use('/api/platform-branding', platformBrandingRoutes);
app.use('/api/platform/public-marketing-pages', publicMarketingPagesAdminRoutes);
app.use('/api/platform/business-onboarding', adminBusinessOnboardingRouter);
app.use('/api/beta-feedback', betaFeedbackRoutes);
app.use('/api/platform-retention-settings', platformRetentionSettingsRoutes);
app.use('/api/onboarding-packages', onboardingPackageRoutes);
app.use('/api/public/office-lobby', officeLobbyRoutes);
app.use('/api/public/office-kiosk', officeKioskAccessRoutes);
app.use('/api/public/office-arrivals', officeArrivalPublicRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/email-templates', emailTemplateRoutes);
app.use('/api/email-settings', emailSettingsRoutes);
app.use('/api/email-senders', emailSenderIdentityRoutes);
app.use('/api/notification-triggers', notificationTriggerAdminRoutes);
// Season banner/logo images are public (loaded by <img> which can't send auth headers).
// Must be registered before any catch-all '/api' router that uses router.use(authenticate).
app.get('/api/learning-program-classes/:classId/banner', serveSeasonBanner);
app.get('/api/learning-program-classes/:classId/logo', serveSeasonLogo);

// Public join-info endpoints must register before catch-all `/api` routers that call authenticate.
app.use('/api/supervision', supervisionSessionsRoutes);
app.use('/api/team-meetings', teamMeetingsRoutes);
app.use('/api/meeting-reservations', meetingReservationRoutes);
app.use('/api/public/meeting-reservations', publicMeetingReservationRoutes);
// Signed-out interview candidates and calendar guests must reach token-based
// entry before userCommunicationRoutes applies its catch-all login check.
app.use('/api/meeting-calendar', meetingCalendarRoutes);

// Quick View must mount before catch-all `/api` routers that call router.use(authenticate),
// so passcode sessions are not rejected as missing JWT ("No token provided").
app.use('/api/quick-view', quickViewRoutes);
app.use('/api/mobile', (await import('./routes/mobile.routes.js')).default);
// Family cookies are restricted to /api/family; keep sharing controls inside that path.
app.use('/api/family/calendar-sharing', calendarSharingRoutes);
app.use('/api/family', familyRoutes);
app.use('/api/calendar-sharing', calendarSharingRoutes);
app.use('/api/meeting-invitations', meetingInvitationsRoutes);

// Public intake lookup is validated by its active form key before catch-all auth routers.
app.use('/api/address-lookup', addressAutocompleteRoutes);
app.use('/api', userCommunicationRoutes);
app.use('/api', userAdminDocsRoutes);
app.use('/api/users', userPreferencesRoutes);
app.use('/api/branding-templates', brandingTemplateRoutes);
app.use('/api/fonts', fontRoutes);
app.use('/api/activity-log', activityLogRoutes);
app.use('/api/user-nav', userNavRoutes);
app.use('/api/supervisor-assignments', supervisorAssignmentRoutes);
app.use('/api/agency-campaigns', agencyCampaignsRoutes);
app.use('/api/organizations', referralUploadRoutes); // Organization routes (referral upload, etc.)
app.use('/api/referrals', referralOcrRoutes);
app.use('/api/referral-packet-drafts', referralPacketDraftRoutes);
app.use('/api/public-intake', publicIntakeRoutes);
app.use('/api/public/treatment-plan-ack', publicTreatmentPlanAckRoutes);
app.use('/api/public/clinical-document-requests', publicClinicalDocumentShareRoutes);
app.use('/api/clinical-document-requests', clinicalDocumentShareRoutes);
app.use('/api/portal/clinical-document-requests', portalClinicalDocumentShareRoutes);
app.use('/api/intake-links', intakeLinksRoutes);
app.use('/api/admin/translations', adminTranslationsRoutes);
app.use('/api/directory', directoryRoutes);
app.use('/api/intake-field-templates', intakeFieldTemplatesRoutes);
app.use('/api/unassigned-documents', unassignedDocumentsRoutes);
app.use('/api/school-portal', schoolPortalRoutes); // School portal routes (restricted client views)
app.use('/api/school-contact-plan', schoolContactPlanRoutes);
app.use('/api/school-reinit', schoolReinitRoutes);
app.use('/api/client-updates', clientUpdatesRoutes);
app.use('/api/school-onboarding', schoolOnboardingRoutes);
app.use('/api/materials-requests', materialsRequestsRoutes);
app.use('/api/provider-year-update', providerYearUpdateRoutes);
app.use('/api/provider-update', providerUpdateRoutes);
app.use('/api/provider-action', providerActionRoutes);
app.use('/api/client-exchange', clientExchangeRoutes);
app.use('/api/office-clients', officeClientManagementRoutes);
app.use('/api/school-portal', agencyMarketingSplashPortalRoutes); // School portal — marketing splash fetch + dismiss
app.use('/api/marketing-splashes', agencyMarketingSplashDashboardRoutes); // Regular dashboard — marketing splash fetch + dismiss
app.use('/api/agency-marketing-splashes', agencyMarketingSplashManagerRoutes);
app.use('/api/referrals', referralRoutes); // Referral pipeline routes
app.use('/api/referral-directory', referralDirectoryRoutes); // External referral source catalog (migrations 735-737)
app.use('/api/fax-intake', faxIntakeRoutes);
app.use('/api/client-referral-links', clientReferralLinksRoutes);
app.use('/api/clients', clientRoutes); // Client management routes
app.use('/api/family-document-sessions', familyDocumentSessionRoutes);
app.use('/api/dependent-portal', dependentPortalRoutes);
app.use('/api/client-support', clientSupportRoutes);
app.use('/api/guardian-portal', guardianPortalRoutes); // Guardian portal routes
app.use('/api/portal-activity-watches', portalActivityWatchesRoutes);
app.use('/api/bulk-import', bulkImportRoutes); // Bulk import routes (legacy migration tool)
app.use('/api/office-schedule', officeScheduleRoutes);
app.use('/api/learning-billing', learningBillingRoutes);
app.use('/api/guardian-billing', guardianBillingRoutes);
app.use('/api/qa-payments', qaPaymentsRoutes);
app.use('/api/qa-readiness', qaReadinessRoutes);
app.use('/api/family-billing', familyLedgerRoutes);
app.use('/api/portal-migration', portalMigrationRoutes);
app.use('/api/family-cost-estimates', familyCostEstimatesRoutes);
app.use('/api/learning-program-classes', learningProgramClassesRoutes);
app.use('/api/learning-standards', learningStandardsRoutes);
app.use('/api/learning-goals', learningGoalsRoutes);
app.use('/api/learning-progress', learningProgressRoutes);
app.use('/api/learning-assignments', learningAssignmentsRoutes);
app.use('/api/learning-content', learningContentGenerationRoutes);
app.use('/api/learning-recommendations', learningRecommendationsRoutes);
app.use('/api/learning-class-sessions', learningClassSessionsRoutes);
app.use('/api/tutoring-learning-os', tutoringLearningOsRoutes);
app.use('/api/tutoring-sessions', bookedTutoringRoomRoutes);
app.use('/api/tutoring-guest', (await import('./routes/tutoringGuest.routes.js')).default);
app.use('/api/tutoring-library', (await import('./routes/tutoringResourceLibrary.routes.js')).default);
app.use('/api/tutoring-workspace', tutoringWorkspaceRoutes);
app.use('/api/club-store', clubStoreRoutes);
app.use('/api/summit-stats', summitStatsRoutes);
app.use('/api/user-safety', userSafetyRoutes);
app.use('/api/strava', stravaRoutes);
app.use('/api/garmin', garminRoutes);
app.use('/api/billing-policy', billingPolicyRoutes);
app.use('/api/clinical-data', clinicalDataRoutes);
app.use('/api/finance-operations', financeOperationsRoutes);
app.use('/api/organization-agreements', organizationAgreementsRoutes);
app.use('/api/public/mh4kidz/donations', publicDonationsRoutes);
app.use('/api/medical-billing', medicalBillingRoutes);
app.use('/api/tenant-booking', tenantServicesRoutes);
app.use('/api/appointments', appointmentRoutes);
app.use('/api/secure-session-comments', secureSessionCommentsRoutes);
app.use('/api/secure-family-sharing-notice', sharedFamilyNoticeRoutes);

app.use('/api/offices', officeSettingsRoutes);
app.use('/api/office-slots', officeSlotActionsRoutes);
app.use('/api/office-review', officeReviewRoutes);
app.use('/api/availability', availabilityRoutes);
app.use('/api/skill-builders', skillBuildersProviderHubRoutes);
app.use('/api/hiring', hiringRoutes);
app.use('/api/contracts', contractGeneratorRoutes);
app.use('/api/evaluations', employeeEvaluationRoutes);
app.use('/api/outreach', outreachHubRoutes);
app.use('/api/employee-relations', employeeRelationsRoutes);
app.use('/api/lifecycle', lifecycleRoutes);
app.use('/api/gear-inventory', gearInventoryRoutes);
app.use('/api/prehire-portal', prehirePortalRoutes);
app.use('/api/overlays', agencyPageOverlaysRoutes);
app.use('/api/agents', agentsRoutes);
app.use('/api/clinical-notes', clinicalNoteGeneratorRoutes);
app.use('/api/narriva', narrivaRoutes);
app.use('/api/session-recordings', sessionRecordingRoutes);
app.use('/api/compliance-corner', complianceCornerRoutes);
app.use('/api', researchCandidateRoutes);
  app.use('/api/voice-video', voiceVideoRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/sms-numbers', smsNumbersRoutes);
app.use('/api/extensions', extensionsRoutes);
app.use('/api/contacts', contactsRoutes);
app.use('/api/presence', presenceRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/kudos', kudosRoutes);
app.use('/api/kiosk', kioskRoutes);
app.use('/api/emergency-broadcasts', emergencyBroadcastRoutes);
app.use('/api/payroll', payrollRoutes);
app.use('/api/accountability', accountabilityRoutes);
app.use('/api/company-car', companyCarRoutes);
app.use('/api/company-events', companyEventClientsRoutes);
app.use('/api/company-events', companyEventStaffingRoutes);
app.use('/api/surveys', surveyRoutes);
app.use('/api/facilitator-availability', facilitatorAvailabilityEmployeeRoutes);
app.use('/api/agencies/:agencyId/facilitator-availability', facilitatorAvailabilityAdminRoutes);
app.use('/api/budget', (req, res, next) => {
  import('./routes/budget.routes.js')
    .then((m) => m.default(req, res, next))
    .catch(next);
});
app.use('/api/weather', weatherRoutes);
app.use('/api/receivables', receivablesRoutes);
app.use('/api/psychotherapy-compliance', psychotherapyComplianceRoutes);
app.use('/api/platform-revenue', platformRevenueRoutes);
app.use('/api/billing-reports', billingReportsRoutes);
app.use('/api/executive-report', executiveReportRoutes);
app.use('/api/billing', billingRoutes);
app.use('/api/business-lifecycle', businessLifecycleRoutes);
app.use('/api/client-settings', clientSettingsRoutes);
app.use('/api/provider-settings', providerSettingsRoutes);
app.use('/api/provider-search', providerSearchRoutes);
app.use('/api/note-aid', noteAidRoutes);
app.use('/api/training-builder', trainingBuilderRoutes);
app.use('/api/communications', communicationsRoutes);
app.use('/api/provider-import', providerImportRoutes);
app.use('/api/admin/mbox-import', mboxImportRoutes);
app.use('/api/school-settings', schoolSettingsRoutes);
app.use('/api/bulk-client-upload', bulkClientUploadRoutes);
app.use('/api/bulk-school-upload', bulkSchoolUploadRoutes);
app.use('/api/provider-scheduling', providerSchedulingRoutes);
app.use('/api/auricwell-agenda-import', auricwellAgendaImportRoutes);
app.use('/api/school-appointment-transition', schoolAppointmentTransitionRoutes);
app.use('/api/provider-self', providerSelfRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/support-tickets', supportTicketsRoutes);
app.use('/api/support-email-review', supportEmailReviewRoutes);
app.use('/api/school-support-reply-library', schoolSupportReplyLibraryRoutes);
app.use('/api/escalations', orgEscalationsRoutes);
app.use('/api/planned-outs', plannedOutsRoutes);
app.use('/api/faqs', faqRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/school-coverage', schoolCoverageRoutes);
app.use('/api/school-reports', schoolReportsRoutes);
app.use('/api/unfinished-digital-forms', unfinishedDigitalFormsRoutes);
app.use('/api/phi-documents', phiDocumentsRoutes);

// Error handling middleware
app.use((err, req, res, next) => {
  if (err.code === NOTICE_REQUIRED && !res.headersSent) {
    res.set('Cache-Control', 'no-store');
    return issueSignInNoticeKey(err.recipient)
      .then(key => res.status(403).json({ error: { code: NOTICE_REQUIRED, message: err.message, key } }))
      .catch(error => res.status(error.status || 503).json({ error: {
        message: error.status === 401 ? 'Please sign in again.' : 'The notice is temporarily unavailable. Please try again.',
        ...(error.status === 401 ? { code: 'SESSION_EXPIRED' } : {})
      } }));
  }
  if (/^\/api\/auricwell-records(?:\/|$)/.test(req.path) && !res.headersSent) return recordsError(err, req, res);
  // Expected / soft denials (e.g. hiring polled with a stale agencyId) — respond without log spam.
  if (!err?.quiet && !logAgencyScopeDenial(err, req)) {
    console.error('Error:', err);
    console.error('Error stack:', err.stack);
    console.error('Error details:', {
      message: err.message,
      code: err.code,
      sqlMessage: err.sqlMessage,
      sqlState: err.sqlState
    });
  }

  // Normalize common MySQL errors into actionable 4xx responses
  const sqlMessage = String(err.sqlMessage || err.message || '');
  const isForeignKeyError =
    err.code === 'ER_NO_REFERENCED_ROW_2' ||
    err.errno === 1452 ||
    sqlMessage.includes('a foreign key constraint fails');
  const isEnumTruncation =
    err.code === 'ER_WARN_DATA_TRUNCATED' ||
    sqlMessage.toLowerCase().includes('data truncated for column');

  if (!err.status && isForeignKeyError) {
    return res.status(400).json({
      error: {
        message:
          'Invalid reference value (foreign key constraint). Please verify the referenced record still exists (agency/user/pay period/etc).',
        ...(config.nodeEnv === 'development' && {
          code: err.code,
          sqlMessage: err.sqlMessage,
          sqlState: err.sqlState
        })
      }
    });
  }

  if (!err.status && isEnumTruncation) {
    const enumColumnMatch = sqlMessage.match(/column '([^']+)'/i);
    const enumColumn = enumColumnMatch?.[1] || null;
    const enumHint = enumColumn === 'document_type'
      ? 'Invalid document type enum value. Run the latest DB migrations (including migrations 417 and 440 for document type expansions).'
      : enumColumn === 'document_action_type'
        ? 'Invalid document action type enum value. Run the latest DB migrations to expand supported action types.'
        : enumColumn === 'action_type'
          ? 'Invalid audit action_type enum value. Run the latest DB migrations (including 1308 for client intake note actions).'
          : 'Invalid enum value provided. Run the latest DB migrations to expand supported values.';
    return res.status(400).json({
      error: {
        message: enumHint,
        ...(config.nodeEnv === 'development' && {
          code: err.code,
          enumColumn,
          sqlMessage: err.sqlMessage,
          sqlState: err.sqlState
        })
      }
    });
  }

  const familySharingDetails = safeFamilySharingErrorDetails(err);
  if (familySharingDetails.code || ['DIAGNOSIS_REVIEW_REQUIRED','ACTIVITY_REVIEW_REQUIRED','MFA_REQUIRED','MFA_FRESH_REQUIRED'].includes(err.code)) {
    res.removeHeader('Content-Disposition');
    res.removeHeader('Content-Type');
    res.setHeader('Cache-Control', 'no-store');
  }
  res.status(err.status || 500).json({
    error: {
      message: publicErrorMessage(err),
      ...familySharingDetails,
      ...(err.code === 'DIAGNOSIS_REVIEW_REQUIRED' ? { code:err.code, issues:err.issues || [] } : {}),
      ...(err.code === 'PROVIDER_TIME_CONFLICT' ? { code: err.code, overridable: !!err.overridable } : {}),
      ...(err.code === 'PAYMENT_SETUP_REVIEW_REQUIRED' ? { code: err.code } : {}),
      ...(['CLINICAL_DRAFT_CONFLICT','CLINICAL_DRAFT_REVISION_REQUIRED','CLINICAL_DRAFT_NOT_EDITABLE','CLINICAL_WORK_ARCHIVED',
        'CLINICAL_DRAFT_HISTORY_UNAVAILABLE','CLINICAL_DRAFT_HISTORY_DISABLED','CLINICAL_DRAFT_HISTORY_SCOPE','CLINICAL_DRAFT_HISTORY_TEXT',
        'CLINICAL_DRAFT_HISTORY_CHANGED','CLINICAL_DRAFT_HISTORY_LEGACY_SCOPE',
        'CLINICAL_RECOVERY_UNAVAILABLE','CLINICAL_RECOVERY_KEY_UNAVAILABLE','CLINICAL_RECOVERY_INVALID','CLINICAL_RECOVERY_SCOPE_CHANGED',
        'CLINICAL_RECOVERY_NOT_EDITABLE','CLINICAL_RECOVERY_TOO_LARGE'].includes(err.code) ? { code: err.code } : {}),
      ...(['SMS_DELIVERY_REVIEW_REQUIRED','SMS_ACCEPTANCE_RECORDING_PENDING','SMS_PROVIDER_REJECTED','SMS_NOT_SUBMITTED'].includes(err.code) ? {
        code: err.code, ...(err.requiresDeliveryReview ? { requiresDeliveryReview: true, details: { messageLogId: Number(err.details?.messageLogId), deliveryOutcome: err.details?.deliveryOutcome } } : {})
      } : {}),
      ...(['CONVERSA_INTENT_INVALID','CONVERSA_INTENT_CONFLICT','CONVERSA_SEND_REVIEW_REQUIRED','CONVERSA_SEND_ALREADY_RECORDED','CONVERSA_SEND_NOT_SUBMITTED'].includes(err.code) ? { code: err.code, details: { intentId: Number(err.details?.intentId) || null } } : {}),
      ...(err.code === 'INSURANCE_VERIFICATION_REQUIRED' ? { code: err.code, clientId: Number(err.details?.clientId), agencyId: Number(err.details?.agencyId) } : {}),
      ...(err.code === 'RECIPIENT_AVAILABILITY_CHOICE_REQUIRED' ? { code: err.code, availability: err.availability } : {}),
      ...(['ACTIVITY_REVIEW_REQUIRED','MFA_REQUIRED','MFA_FRESH_REQUIRED','SELF_APPROVAL_FORBIDDEN','INVALID_REVIEW_REQUEST','INVALID_REVIEW','LOGIN_PROTECTION_UNAVAILABLE','EMAIL_RECIPIENT_REQUIRED','ACCOUNT_DISABLED','ACCOUNT_UNAVAILABLE'].includes(err.code) ? { code: err.code } : {}),
      ...(config.nodeEnv === 'development' && { 
        stack: err.stack,
        code: err.code,
        sqlMessage: err.sqlMessage,
        sqlState: err.sqlState
      })
    }
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: { message: 'Route not found' } });
});

import {
  shouldStartServerBackgroundJobs,
  shouldUseWorkerLeaderLease,
  canRunServerBackgroundTick
} from './services/serverBackgroundJobsPolicy.js';
import {
  createWorkerLeaderCoordinator,
  registerGlobalWorkerCoordinator,
  releaseGlobalWorkerLeaderLease,
  getGlobalWorkerLeaderSnapshot
} from './services/workerLeaderLease.service.js';

// Export app for bootstrap.js (Cloud Run). When run directly (dev), listen here.
let schoolScheduleTrainingRunning = false;
const schoolScheduleTrainingTick = async () => {
  if (schoolScheduleTrainingRunning) return;
  schoolScheduleTrainingRunning = true;
  try {
    const { runSchoolScheduleTrainingTick } = await import('./services/schoolScheduleTraining.service.js');
    const results = await runSchoolScheduleTrainingTick();
    if (Array.isArray(results) && results.some(result => result?.error || result?.skipped === 'existing_delivery_pending_review')) console.warn('[school-schedule-training] Email delivery needs review or retry.');
  } catch (error) {
    if (error.code !== 'ER_NO_SUCH_TABLE') console.warn('[school-schedule-training]', error.code || 'tick_failed');
  } finally { schoolScheduleTrainingRunning = false; }
};

export { app };
const PORT_RAW = process.env.PORT ?? config.port ?? 8080;
const PORT = Number.parseInt(String(PORT_RAW), 10) || 8080;
const HOST = '0.0.0.0';
const isBootstrap = process.argv[1]?.includes('bootstrap');
if (!isBootstrap) {
  const meetingHttpServer = app.listen(PORT, HOST, () => {
    console.log(`🚀 Server running on http://${HOST}:${PORT}`);
    console.log(`📝 Environment: ${config.nodeEnv}`);
  });
  attachMeetingDialInAudio(meetingHttpServer);
}

// Local API startup does not schedule shared-database maintenance or deliveries.
function registerManagedBackgroundWorkers({ setInterval, setTimeout }) {
  setTimeout(schoolScheduleTrainingTick, 30_000).unref();
  setInterval(schoolScheduleTrainingTick, 5 * 60_000).unref();

  // Run pending schema migrations on startup (safe/idempotent column additions)
  (async () => {
    try {
      const { default: pool } = await import('./config/database.js');
      const { checkUsersRoleIntegrity } = await import('./utils/roleIntegrity.js');
      // Alert-only: never auto-remap roles (bulk role switching is itself the failure mode).
      await checkUsersRoleIntegrity(pool, { logger: console });
      // Migration 691 – season banner/logo columns
      const [cols] = await pool.execute(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'learning_program_classes'
           AND COLUMN_NAME = 'banner_image_path'`
      );
      if (!cols.length) {
        await pool.execute(
          `ALTER TABLE learning_program_classes
             ADD COLUMN banner_image_path VARCHAR(512) NULL DEFAULT NULL AFTER season_announcement_text,
             ADD COLUMN banner_focal_x    DECIMAL(5,2) NOT NULL DEFAULT 50.00,
             ADD COLUMN banner_focal_y    DECIMAL(5,2) NOT NULL DEFAULT 50.00,
             ADD COLUMN logo_image_path   VARCHAR(512) NULL DEFAULT NULL`
        );
        console.log('[startup] Migration 691 applied: season banner/logo columns added');
      }
    } catch (err) {
      console.warn('[startup] Migration 691 check skipped:', err.message);
    }
  })();

  // Migration 692 – max_heartrate + splits_json on challenge_workouts
  (async () => {
    try {
      const { default: pool } = await import('./config/database.js');
      const [cols] = await pool.execute(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'challenge_workouts'
           AND COLUMN_NAME = 'splits_json'`
      );
      if (!cols.length) {
        await pool.execute(
          `ALTER TABLE challenge_workouts
             ADD COLUMN max_heartrate SMALLINT UNSIGNED NULL DEFAULT NULL AFTER average_heartrate,
             ADD COLUMN splits_json   JSON NULL DEFAULT NULL AFTER max_heartrate`
        );
        console.log('[startup] Migration 692 applied: max_heartrate + splits_json added to challenge_workouts');
      }
    } catch (err) {
      console.warn('[startup] Migration 692 check skipped:', err.message);
    }
  })();

  // Migration 694 – comment attachment + icon on challenge_workout_comments
  (async () => {
    try {
      const { default: pool } = await import('./config/database.js');
      const [cols] = await pool.execute(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'challenge_workout_comments'
           AND COLUMN_NAME = 'attachment_path'`
      );
      if (!cols.length) {
        await pool.execute(
          `ALTER TABLE challenge_workout_comments
             ADD COLUMN attachment_path VARCHAR(512) NULL DEFAULT NULL AFTER comment_text,
             ADD COLUMN icon_id         INT          NULL DEFAULT NULL AFTER attachment_path`
        );
        console.log('[startup] Migration 694 applied: attachment_path + icon_id added to challenge_workout_comments');
      }
    } catch (err) {
      console.warn('[startup] Migration 694 check skipped:', err.message);
    }
  })();

  // Migration 693 – user profile fields on users table (gender, DOB, fitness background, etc.)
  // Storing these directly on users guarantees they persist regardless of challenge_member_applications.
  (async () => {
    try {
      const { default: pool } = await import('./config/database.js');
      const [cols] = await pool.execute(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'
           AND COLUMN_NAME = 'profile_gender'`
      );
      if (!cols.length) {
        await pool.execute(
          `ALTER TABLE users
             ADD COLUMN profile_gender                VARCHAR(100)     NULL DEFAULT NULL,
             ADD COLUMN profile_date_of_birth         DATE             NULL DEFAULT NULL,
             ADD COLUMN profile_average_miles_per_week DECIMAL(6,2)    NULL DEFAULT NULL,
             ADD COLUMN profile_average_hours_per_week DECIMAL(6,2)    NULL DEFAULT NULL,
             ADD COLUMN profile_heard_about_club       TEXT             NULL DEFAULT NULL,
             ADD COLUMN profile_running_fitness_background TEXT         NULL DEFAULT NULL,
             ADD COLUMN profile_current_fitness_activities TEXT         NULL DEFAULT NULL`
        );
        console.log('[startup] Migration 693 applied: user profile columns added to users table');
      }
    } catch (err) {
      console.warn('[startup] Migration 693 check skipped:', err.message);
    }
  })();

  // Migration 695 – auto-import preferences on user_preferences
  (async () => {
    try {
      const { default: pool } = await import('./config/database.js');
      const [cols] = await pool.execute(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_preferences'
           AND COLUMN_NAME = 'auto_import_settings'`
      );
      if (!cols.length) {
        await pool.execute(
          `ALTER TABLE user_preferences
             ADD COLUMN auto_import_settings JSON NULL DEFAULT NULL COMMENT 'per-user auto-import config: {platform, allowedActivityTypes[], enabled}'`
        );
        console.log('[startup] Migration 695 applied: auto_import_settings added to user_preferences');
      }
    } catch (err) {
      console.warn('[startup] Migration 695 check skipped:', err.message);
    }
  })();

  // Migration 697 – source_workout_id + source_class_id on club_feed_posts
  (async () => {
    try {
      const { default: pool } = await import('./config/database.js');
      const [cols] = await pool.execute(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'club_feed_posts'
           AND COLUMN_NAME = 'source_workout_id'`
      );
      if (!cols.length) {
        await pool.execute(
          `ALTER TABLE club_feed_posts
             ADD COLUMN source_workout_id INT NULL DEFAULT NULL COMMENT 'challenge_workouts.id if post was created from a season workout',
             ADD COLUMN source_class_id   INT NULL DEFAULT NULL COMMENT 'learning_program_classes.id (season) the workout belongs to'`
        );
        console.log('[startup] Migration 697 applied: source_workout_id + source_class_id added to club_feed_posts');
      }
    } catch (err) {
      console.warn('[startup] Migration 697 check skipped:', err.message);
    }
  })();

  // Migration 698 – race result columns on challenge_workouts
  (async () => {
    try {
      const { default: pool } = await import('./config/database.js');
      const [cols] = await pool.execute(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'challenge_workouts'
           AND COLUMN_NAME = 'race_chip_time_seconds'`
      );
      if (!cols.length) {
        await pool.execute(
          `ALTER TABLE challenge_workouts
             ADD COLUMN race_distance_miles   DECIMAL(6,2) NULL DEFAULT NULL AFTER is_race,
             ADD COLUMN race_chip_time_seconds INT UNSIGNED NULL DEFAULT NULL AFTER race_distance_miles,
             ADD COLUMN race_overall_place    INT UNSIGNED NULL DEFAULT NULL AFTER race_chip_time_seconds`
        );
        console.log('[startup] Migration 698 applied: race result columns added to challenge_workouts');
      }
    } catch (err) {
      console.warn('[startup] Migration 698 check skipped:', err.message);
    }
  })();

  // Migration 699 – manager_edited flag on challenge_workouts
  (async () => {
    try {
      const { default: pool } = await import('./config/database.js');
      const [cols] = await pool.execute(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'challenge_workouts'
           AND COLUMN_NAME = 'manager_edited'`
      );
      if (!cols.length) {
        await pool.execute(
          `ALTER TABLE challenge_workouts
             ADD COLUMN manager_edited TINYINT(1) NOT NULL DEFAULT 0 AFTER proof_reviewed_at`
        );
        console.log('[startup] Migration 699 applied: manager_edited added to challenge_workouts');
      }
    } catch (err) {
      console.warn('[startup] Migration 699 check skipped:', err.message);
    }
  })();

  // Migration 819 – manager edit audit columns on challenge_workouts
  (async () => {
    try {
      const { default: pool } = await import('./config/database.js');
      const [cols] = await pool.execute(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'challenge_workouts'
           AND COLUMN_NAME = 'manager_edited_at'`
      );
      if (!cols.length) {
        await pool.execute(
          `ALTER TABLE challenge_workouts
             ADD COLUMN manager_edited_by_user_id INT NULL DEFAULT NULL AFTER manager_edited,
             ADD COLUMN manager_edited_at DATETIME NULL DEFAULT NULL AFTER manager_edited_by_user_id`
        );
        console.log('[startup] Migration 819 applied: manager_edited_by_user_id + manager_edited_at added to challenge_workouts');
      }
    } catch (err) {
      console.warn('[startup] Migration 819 check skipped:', err.message);
    }
  })();

  // Migration 733 – is_required flag on challenge_custom_field_definitions
  // Without this, public season fast-track invite pages crash with
  // "Unknown column 'is_required' in 'field list'" because both the
  // resolveInviteToken endpoint and SstcMemberApplicationView depend on it.
  (async () => {
    try {
      const { default: pool } = await import('./config/database.js');
      const [tableExists] = await pool.execute(
        `SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'challenge_custom_field_definitions'`
      );
      if (!tableExists.length) return; // Table not yet created (pre-637); nothing to do.
      const [cols] = await pool.execute(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'challenge_custom_field_definitions'
           AND COLUMN_NAME = 'is_required'`
      );
      if (!cols.length) {
        await pool.execute(
          `ALTER TABLE challenge_custom_field_definitions
             ADD COLUMN is_required TINYINT(1) NOT NULL DEFAULT 0 AFTER unit_label`
        );
        console.log('[startup] Migration 733 applied: is_required added to challenge_custom_field_definitions');
      }
    } catch (err) {
      console.warn('[startup] Migration 733 check skipped:', err.message);
    }

  })();

  // Migration 740 – team_id on challenge_member_invites (team-specific invite links)
  (async () => {
    try {
      const { default: pool } = await import('./config/database.js');
      const [[col]] = await pool.execute(
        `SELECT 1 FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME   = 'challenge_member_invites'
           AND COLUMN_NAME  = 'team_id'`
      );
      if (!col) {
        await pool.execute(
          `ALTER TABLE challenge_member_invites
             ADD COLUMN team_id INT NULL DEFAULT NULL COMMENT 'FK to challenge_teams — pre-assigns joiners to a specific team'`
        );
        console.log('[startup] Migration 740 applied: team_id added to challenge_member_invites');
      }
    } catch (err) {
      console.warn('[startup] Migration 740 check skipped:', err.message);
    }
  })();

  // Migration 741 – field definitions on Skill Builders program documents +
  // per-user class document responses for the Class Presentation Dashboard.
  (async () => {
    try {
      const { default: pool } = await import('./config/database.js');

      const [[programDocsTable]] = await pool.execute(
        `SELECT 1 AS ok
           FROM information_schema.TABLES
          WHERE TABLE_SCHEMA = DATABASE()
            AND TABLE_NAME = 'skill_builders_event_program_documents'`
      );
      if (programDocsTable) {
        const [fieldCols] = await pool.execute(
          `SELECT COLUMN_NAME
             FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME = 'skill_builders_event_program_documents'
              AND COLUMN_NAME = 'field_definitions'`
        );
        if (!fieldCols.length) {
          await pool.execute(
            `ALTER TABLE skill_builders_event_program_documents
               ADD COLUMN field_definitions LONGTEXT NULL AFTER file_size_bytes`
          );
          console.log('[startup] Migration 741 applied: field_definitions added to skill_builders_event_program_documents');
        }
      }

      await pool.execute(
        `CREATE TABLE IF NOT EXISTS skill_builders_class_document_responses (
           id INT NOT NULL AUTO_INCREMENT,
           company_event_id INT NOT NULL,
           program_document_id INT NOT NULL,
           participant_user_id INT NOT NULL,
           response_values LONGTEXT NULL,
           status VARCHAR(32) NOT NULL DEFAULT 'draft',
           started_at DATETIME NULL DEFAULT NULL,
           completed_at DATETIME NULL DEFAULT NULL,
           last_saved_at DATETIME NULL DEFAULT NULL,
           created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
           updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
           PRIMARY KEY (id),
           UNIQUE KEY uq_sb_class_doc_response (company_event_id, program_document_id, participant_user_id),
           KEY idx_sb_class_doc_response_event (company_event_id),
           KEY idx_sb_class_doc_response_document (program_document_id),
           KEY idx_sb_class_doc_response_user (participant_user_id)
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
      );
    } catch (err) {
      console.warn('[startup] Migration 741 check skipped:', err.message);
    }
  })();




  // ── Batched pre-hire notification processor ────────────────────────────────
  const prepareApplicants = async () => {
    try {
      const { processCandidatePreparation } = await import('./services/hiringCandidatePreparation.service.js');
      await processCandidatePreparation();
    } catch (err) { console.error('[hiring preparation]', err?.message); }
  };
  void prepareApplicants();
  setInterval(prepareApplicants, 30 * 1000);
  // Checks every 60 s for overdue prehire_notification_queue rows and sends
  // one batched email per candidate with a fresh portal token.
  const processPrehireNotifications = async () => {
    try {
      const { processOverduePrehireNotifications } = await import('./services/prehireNotification.service.js');
      await processOverduePrehireNotifications();
    } catch (err) {
      console.error('[prehireNotification] processor error:', err?.message);
    }
  };
  processPrehireNotifications();
  setInterval(processPrehireNotifications, 60 * 1000); // every 60 seconds

  const processSchoolStaffAccountAccessEmails = async () => {
    try {
      const { processDueSchoolStaffAccountAccessEmails } = await import('./services/schoolStaffAccountAccessEmail.service.js');
      await processDueSchoolStaffAccountAccessEmails();
    } catch (err) {
      if (err?.code !== 'ER_NO_SUCH_TABLE') {
        console.error('[schoolStaffAccountAccessEmail] processor error:', err?.message);
      }
    }
  };
  processSchoolStaffAccountAccessEmails();
  setInterval(processSchoolStaffAccountAccessEmails, 10 * 1000);

  const processAdminUpdates = async () => {
    try {
      const { processDueAdminUpdates } = await import('./services/adminUpdate.service.js');
      await processDueAdminUpdates();
    } catch (err) {
      if (err?.code !== 'ER_NO_SUCH_TABLE') {
        console.error('[adminUpdate] processor error:', err?.message);
      }
    }
  };
  processAdminUpdates();
  setInterval(processAdminUpdates, 60 * 1000);
  let transitionCampaignBusy = false;
  const transitionCampaignTick = async () => {
    if (transitionCampaignBusy) return;
    transitionCampaignBusy = true;
    try {await (await import('./services/portalTransitionCampaign.service.js')).processPortalTransitionCampaign();}
    catch(error) {console.error('[portal transition campaign]',error.code || 'processing_failed');}
    finally {transitionCampaignBusy = false;}
  };
  void transitionCampaignTick();
  setInterval(transitionCampaignTick,60*1000).unref();
  let portalOnboardingBusy = false;
  const processPortalOnboarding = async () => {
    if (portalOnboardingBusy) return;
    portalOnboardingBusy = true;
    try { const {processPortalOnboardingReminders}=await import('./services/portalOnboardingReminders.service.js'); await processPortalOnboardingReminders(); }
    catch(error) { if(error.code!=='ER_NO_SUCH_TABLE') console.error('[portal onboarding]',error.code||'processing_failed'); }
    finally {portalOnboardingBusy=false;}
  };
  void processPortalOnboarding();
  setInterval(processPortalOnboarding, 60*60*1000).unref();
  let credentialingRemindersBusy = false;
  let schoolWeekdayFollowupsBusy = false;
  const schoolWeekdayFollowupTick = async () => {
    if(schoolWeekdayFollowupsBusy)return;
    schoolWeekdayFollowupsBusy=true;
    try {await (await import('./services/schoolWeekdayFollowups.service.js')).processSchoolWeekdayFollowups();}
    catch(error) {if(error.code!=='ER_NO_SUCH_TABLE')console.error('[school weekday followups]',error.code||'processing_failed');}
    finally {schoolWeekdayFollowupsBusy=false;}
  };
  void schoolWeekdayFollowupTick();
  setInterval(schoolWeekdayFollowupTick,60000).unref();
  const credentialingReminderTick = async () => {
    if (credentialingRemindersBusy) return;
    credentialingRemindersBusy = true;
    try { await (await import('./services/credentialingOperations.service.js')).processCredentialingReminders(); }
    catch (error) { if (error.code !== 'ER_NO_SUCH_TABLE') console.error('[credentialing reminders]', error.code || 'processing_failed'); }
    finally { credentialingRemindersBusy = false; }
  };
  void credentialingReminderTick();
  setInterval(credentialingReminderTick, 60000).unref();
  let trainingNoticesBusy = false;
  let credentialNoticesBusy = false;
  const processCredentialNotices = async () => {
    if (credentialNoticesBusy) return;
    credentialNoticesBusy = true;
    try {
      const { processCredentialChangeNotices } = await import('./services/credentialChangeNotification.service.js');
      await processCredentialChangeNotices();
    } catch (error) { console.error('[credential notices] Retry failed:', error?.code || error?.message); }
    finally { credentialNoticesBusy = false; }
  };
  processCredentialNotices();
  setInterval(processCredentialNotices, 60 * 1000).unref();

  let providerStopNoticesBusy = false;
  const providerStopNoticeTick = async () => {
    if (providerStopNoticesBusy) return;
    providerStopNoticesBusy = true;
    try { await (await import('./services/providerSmsStopNotice.service.js')).processProviderStopNotices(); }
    catch (error) { console.warn('[provider SMS STOP notices]', error.code || 'processing_failed'); }
    finally { providerStopNoticesBusy = false; }
  };
  void providerStopNoticeTick();
  setInterval(providerStopNoticeTick, 60000).unref();

  const processTrainingNotices = async () => {
    if (trainingNoticesBusy) return;
    trainingNoticesBusy = true;
    try {
      const { processQueuedTrainingNotices } = await import('./services/providerUpdateTrainingNotice.service.js');
      await processQueuedTrainingNotices();
    } catch (error) {
      if (error?.code !== 'ER_NO_SUCH_TABLE') console.error('[ProviderUpdate training notices]', error?.message);
    } finally { trainingNoticesBusy = false; }
  };
  setInterval(processTrainingNotices, 60 * 1000).unref();
  let learningAssignmentNoticesBusy = false;
  setInterval(async () => {
    if (learningAssignmentNoticesBusy) return;
    learningAssignmentNoticesBusy = true;
    try { await (await import('./services/learningAssignmentNotice.service.js')).processLearningAssignmentNotices(); }
    catch (error) { console.warn('[Learning assignment notices]', error.code || 'processing_failed'); }
    finally { learningAssignmentNoticesBusy = false; }
  }, 60 * 1000).unref();
  let staffSmsEnrollmentBusy = false;
  setInterval(async () => {
    if (staffSmsEnrollmentBusy) return;
    staffSmsEnrollmentBusy = true;
    try {
      const { processStaffSmsEnrollments } = await import('./services/staffSmsEnrollmentAutomation.service.js');
      await processStaffSmsEnrollments();
    } catch (e) { console.warn('[staffSmsEnrollment]', e?.code || e?.message); }
    finally { staffSmsEnrollmentBusy = false; }
  }, 60 * 1000).unref();

  let providerUpdateRemindersBusy = false;
  const processProviderUpdateReminders = async () => {
    if (providerUpdateRemindersBusy) return;
    providerUpdateRemindersBusy = true;
    try {
      const {providerUpdateReminders} = await import('./services/providerUpdateReminders.service.js');
      await providerUpdateReminders.run();
    } catch (error) {
      console.warn('[ProviderUpdate daily reminders]', error?.code || 'worker_failed');
    } finally { providerUpdateRemindersBusy = false; }
  };
  void processProviderUpdateReminders();
  setInterval(processProviderUpdateReminders, 60 * 1000).unref();

  let personalUpdateNoticesBusy = false;
  setInterval(async () => {
    if (personalUpdateNoticesBusy) return;
    personalUpdateNoticesBusy = true;
    try {
      const {processPersonalUpdateNotices}=await import('./services/providerUpdatePersonalNotice.service.js');
      await processPersonalUpdateNotices();
    } catch (error) {
      if (error?.code !== 'ER_NO_SUCH_TABLE') console.error('[ProviderUpdate personal notices]', error?.message);
    } finally { personalUpdateNoticesBusy = false; }
  }, 60 * 1000).unref();


  // Set up periodic processing of terminated and completed users
  // Run every hour to check for users that need to be marked inactive or archived
  setInterval(async () => {
    try {
      const { processAllUserStatuses } = await import('./services/userStatusProcessor.service.js');
      await processAllUserStatuses();
    } catch (error) {
      console.error('Error in periodic user status processing:', error);
    }
  }, 60 * 60 * 1000); // Every hour
  
  // Also run immediately on startup
  (async () => {
    try {
      const { processAllUserStatuses } = await import('./services/userStatusProcessor.service.js');
      await processAllUserStatuses();
    } catch (error) {
      console.error('Error in initial user status processing:', error);
    }
  })();

  // Set up periodic processing of scheduled branding templates
  // Run daily at midnight to check and apply scheduled templates
  const scheduleBrandingTemplates = async () => {
    try {
      const BrandingTemplateService = (await import('./services/brandingTemplate.service.js')).default;
      await BrandingTemplateService.checkScheduledTemplates();
    } catch (error) {
      // Don't crash if tables don't exist yet (migration not run)
      if (error.code === 'ER_NO_SUCH_TABLE') {
        console.warn('Branding templates tables not found. Run migration 069_create_branding_templates.sql');
      } else {
        console.error('Error in scheduled branding template processing:', error);
      }
    }
  };

  // Calculate milliseconds until next midnight
  const getMsUntilMidnight = () => {
    const now = new Date();
    const midnight = new Date(now);
    midnight.setHours(24, 0, 0, 0);
    return midnight.getTime() - now.getTime();
  };

  // Run immediately on startup
  scheduleBrandingTemplates();

  // Schedule to run daily at midnight
  setTimeout(() => {
    scheduleBrandingTemplates();
    // Then run every 24 hours
    setInterval(scheduleBrandingTemplates, 24 * 60 * 60 * 1000);
  }, getMsUntilMidnight());

  // Clinical Note Generator drafts: auto-archive >7 days; hard-delete >7 years.
  // Run daily at 2:00 AM (best-effort; safe if table doesn't exist yet).
  let auricwellRemindersRunning = false;
  const auricwellReminderTick = async () => {
    if (auricwellRemindersRunning) return;
    auricwellRemindersRunning = true;
    try {
      // A video/email outage must not prevent STOP processing or inbox delivery.
      for (const [name, run] of [
        ['reminders', async () => (await import('./services/auricwell/sessionReminders.js')).runSessionReminders()],
        ['client-messaging', async () => (await import('./services/auricwell/clientMessaging.js')).runClientMessaging()],
      ]) {
        try { await run(); }
        catch (e) { if (e.code !== 'ER_NO_SUCH_TABLE') console.error(`[auricwell-${name}]`, e.code || 'WORKER_FAILED'); }
      }
    }
    catch (e) { if (e.code !== 'ER_NO_SUCH_TABLE') console.error('[auricwell-session-reminders]', e.code || 'REMINDER_FAILED'); }
    finally { auricwellRemindersRunning = false; }
  };
  void auricwellReminderTick();
  setInterval(auricwellReminderTick, 60000).unref();
  let clinicalMaintenanceRunning=false;
  const clinicalMaintenance=async()=>{if(clinicalMaintenanceRunning)return;clinicalMaintenanceRunning=true;try{const {runClinicalSessionMaintenance}=await import('./services/clinicalSessionRetention.service.js');await runClinicalSessionMaintenance();await (await import('./services/bookedTutoringRoom.service.js')).maintainBookedTutoringRooms();await (await import('./services/tutoringGuest.service.js')).sweepTutoringGuestAccess();}catch(error){console.error('[clinical-session-maintenance]',error.code||'MAINTENANCE_FAILED');}finally{clinicalMaintenanceRunning=false;}};
  void clinicalMaintenance();
  setInterval(clinicalMaintenance,15000);

  const scheduleClinicalNoteDraftCleanup = async () => {
    try {
      const ClinicalNoteDraftCleanupService = (await import('./services/clinicalNoteDraftCleanup.service.js')).default;
      const result = await ClinicalNoteDraftCleanupService.run({
        archiveAfterDays: 7,
        hardDeleteAfterDays: 2555,
        workQueueTerminalHours: 24
      });
      const archived = Number(result?.archived || 0);
      const deleted = Number(result?.deleted || 0);
      const workQueueDeleted = Number(result?.workQueueDeleted || 0);
      if (archived > 0) {
        console.log(`[clinical_note_drafts] auto-archived ${archived} records older than 7 days`);
      }
      if (deleted > 0) {
        console.log(`[clinical_note_drafts] hard-deleted ${deleted} records older than 7 years`);
      }
      if (workQueueDeleted > 0) {
        console.log(`[note_aid_work_queue] purged ${workQueueDeleted} signed/completed items older than 24h`);
      }
    } catch (error) {
      if (error.code === 'ER_NO_SUCH_TABLE') {
        console.warn('clinical_note_drafts table not found. Run migration 333_create_clinical_note_drafts.sql');
      } else {
        console.error('Error in clinical note drafts cleanup:', error);
      }
    }
  };

  let calendarSharingRunning = false;
  const syncSharedCalendars = async () => {
    if (calendarSharingRunning) return;
    calendarSharingRunning = true;
    try { const { syncDueCalendarPublications } = await import('./services/calendarPublication.service.js'); await syncDueCalendarPublications(); }
    catch (error) { console.warn('[Calendar sharing] Scheduler unavailable:', error.code || 'unknown'); }
    finally { calendarSharingRunning = false; }
  };
  setTimeout(syncSharedCalendars, 30000);
  setInterval(syncSharedCalendars, 5 * 60 * 1000);
  const reconcilePrivateCalendarCopies = async () => {
    try {
      const { reconcileClientCalendarPrivacy } = await import('./services/calendarPrivacyReconciliation.service.js');
      await reconcileClientCalendarPrivacy();
    } catch (error) {
      console.warn('[Calendar privacy] Reconciliation unavailable:', error.code || 'unknown');
    }
  };
  setTimeout(reconcilePrivateCalendarCopies, 15000);
  setInterval(reconcilePrivateCalendarCopies, 60000);

  // Run immediately on startup (best-effort)
  scheduleClinicalNoteDraftCleanup();

  // Schedule daily at 2:00 AM using the midnight helper
  setTimeout(() => {
    scheduleClinicalNoteDraftCleanup();
    setInterval(scheduleClinicalNoteDraftCleanup, 24 * 60 * 60 * 1000);
  }, getMsUntilMidnight() + (2 * 60 * 60 * 1000));

  const scheduleSkillBuildersClinicalRetention = async () => {
    try {
      const { runSkillBuildersClinicalRetention } = await import(
        './services/skillBuildersSessionClinical.service.js'
      );
      const result = await runSkillBuildersClinicalRetention({ limitRows: 800 });
      const n = Number(result?.deletedNotes || 0);
      const c = Number(result?.deletedCurriculumRows || 0);
      if (n > 0 || c > 0) {
        console.log(`[skill_builders_clinical_retention] deleted notes=${n}, curriculum rows=${c}`);
      }
    } catch (error) {
      if (error.code === 'ER_NO_SUCH_TABLE') {
        console.warn('skill_builders_session_clinical_notes not found. Run migration 589.');
      } else {
        console.error('Error in Skill Builders clinical retention:', error);
      }
    }
  };
  scheduleSkillBuildersClinicalRetention();
  setTimeout(() => {
    scheduleSkillBuildersClinicalRetention();
    setInterval(scheduleSkillBuildersClinicalRetention, 24 * 60 * 60 * 1000);
  }, getMsUntilMidnight() + (3 * 60 * 60 * 1000));

  // Public intake retention: automatic deletion of packets/PHI is disabled.
  // IntakeRetentionCleanupService.run() is a no-op; do not schedule a purge job.

  // Client compliance: promote Scheduled → Being Seen when first_service_at has passed.
  // Runs daily at 5:00 AM so clients are promoted even if nobody saves the checklist again.
  const scheduleClientCompliancePromotion = async () => {
    try {
      const ClientCompliancePromotionService = (await import('./services/clientCompliancePromotion.service.js')).default;
      const result = await ClientCompliancePromotionService.run();
      const n = Number(result?.promoted || 0);
      if (n > 0) console.log(`[client_compliance] promoted ${n} client(s) to Being Seen`);
    } catch (error) {
      console.error('Error in client compliance promotion:', error);
    }
  };
  scheduleClientCompliancePromotion();
  setTimeout(() => {
    scheduleClientCompliancePromotion();
    setInterval(scheduleClientCompliancePromotion, 24 * 60 * 60 * 1000);
  }, getMsUntilMidnight() + (5 * 60 * 60 * 1000));

  // School-year lifecycle calendar: Spring Update open/due, July rollover (portal year / PYU /
  // collaborative enablement Action), fall confirmation due. Runs daily at 5:15 AM.
  const scheduleClientLifecycleCalendar = async () => {
    try {
      const { runClientLifecycleCalendarJob } = await import('./services/clientLifecycleCalendar.service.js');
      const result = await runClientLifecycleCalendarJob();
      if (result?.springOpen || result?.springDue || result?.julyRollover || result?.fallDue) {
        console.log('[client_lifecycle_calendar]', JSON.stringify({
          springOpen: result.springOpen,
          springDue: result.springDue,
          julyRollover: result.julyRollover,
          fallDue: result.fallDue,
          agencies: result.agencies,
          portalSchoolYear: result.portalSchoolYear
        }));
      }
    } catch (error) {
      console.error('Error in client lifecycle calendar job:', error);
    }
  };
  setTimeout(() => {
    scheduleClientLifecycleCalendar();
    setInterval(scheduleClientLifecycleCalendar, 24 * 60 * 60 * 1000);
  }, getMsUntilMidnight() + (5 * 60 * 60 * 1000) + (15 * 60 * 1000));

  // SMS/Voice retention cleanup (message_logs, call_logs, call_voicemails, notification_sms_logs)
  // Runs daily at 3:00 AM. Routine call logs: 3 years; nonclinical SMS: SMS_VOICE_RETENTION_DAYS (365 default).
  // Client-linked records and voicemail are preserved. SMS_VOICE_RETENTION_DAYS=0 disables cleanup.
  const scheduleSmsVoiceRetentionCleanup = async () => {
    try {
      const SmsVoiceRetentionCleanupService = (await import('./services/smsVoiceRetentionCleanup.service.js')).default;
      const result = await SmsVoiceRetentionCleanupService.run({ limit: 500 });
      if (result?.skipped) return;
      const total = Number(result?.total || 0);
      if (total > 0) {
        console.log(
          `[sms_voice_retention] purged ${total} rows (voicemails: ${result?.deletedVoicemails || 0}, calls: ${result?.deletedCallLogs || 0}, messages: ${result?.deletedMessageLogs || 0}, notifications: ${result?.deletedNotificationSms || 0})`
        );
      }
    } catch (error) {
      if (error.code === 'ER_NO_SUCH_TABLE') {
        console.warn('SMS/voice retention tables not found. Run migrations.');
      } else {
        console.error('Error in SMS/voice retention cleanup:', error);
      }
    }
  };

  scheduleSmsVoiceRetentionCleanup();
  setTimeout(() => {
    scheduleSmsVoiceRetentionCleanup();
    setInterval(scheduleSmsVoiceRetentionCleanup, 24 * 60 * 60 * 1000);
  }, getMsUntilMidnight() + (3 * 60 * 60 * 1000));

  // Audit cold-storage lifecycle: export older rows to object storage and prune hot tables.
  // Runs daily at 3:15 AM; exports are chunked by source table.
  const scheduleAuditColdStorage = async () => {
    try {
      const AuditColdStorageService = (await import('./services/auditColdStorage.service.js')).default;
      const result = await AuditColdStorageService.run();
      if (result?.enabled && Number(result?.exported || 0) > 0) {
        console.log(`[audit_cold_storage] exported ${result.exported} rows, deleted ${result.deleted || 0} rows from hot tables`);
      }
    } catch (error) {
      if (error.code === 'ER_NO_SUCH_TABLE') {
        console.warn('Audit cold-storage metadata table not found. Run migration 439_create_audit_cold_storage_exports.sql');
      } else {
        console.error('Error in audit cold-storage scheduler:', error);
      }
    }
  };

  // Run once on startup (best-effort)
  scheduleAuditColdStorage();

  // Schedule daily at 3:15 AM
  setTimeout(() => {
    scheduleAuditColdStorage();
    setInterval(scheduleAuditColdStorage, 24 * 60 * 60 * 1000);
  }, getMsUntilMidnight() + (3.25 * 60 * 60 * 1000));

  // Set up periodic processing of pending user auto-completion
  // Run every hour to check for pending users who should be auto-completed
  setInterval(async () => {
    try {
      const PendingCompletionService = (await import('./services/pendingCompletion.service.js')).default;
      await PendingCompletionService.checkAndAutoCompletePendingUsers();
    } catch (error) {
      // Don't crash if tables don't exist yet (migration not run)
      if (error.code === 'ER_NO_SUCH_TABLE') {
        console.warn('Pending completion tables not found. Run migrations 071 and 072.');
      } else {
        console.error('Error in pending user auto-completion processing:', error);
      }
    }
  }, 60 * 60 * 1000); // Every hour
  
  // Also run immediately on startup
  (async () => {
    try {
      const PendingCompletionService = (await import('./services/pendingCompletion.service.js')).default;
      await PendingCompletionService.checkAndAutoCompletePendingUsers();
    } catch (error) {
      if (error.code !== 'ER_NO_SUCH_TABLE') {
        console.error('Error in initial pending user auto-completion processing:', error);
      }
    }
  })();

  // Repair missed NPI/profile/lifecycle updates and keep explicit NPI ownership
  // aligned with current credentialing permissions. The DB lock covers all replicas.
  const scheduleProviderNpiFollowups = async () => {
    try {
      if (!await canRunServerBackgroundTick()) return;
      const { reconcileProviderNpiFollowups } = await import('./services/providerNpiFollowup.service.js');
      await reconcileProviderNpiFollowups();
    } catch (error) {
      console.error('[provider NPI follow-ups]', error?.code || 'reconcile_failed');
    }
  };
  scheduleProviderNpiFollowups();
  setInterval(scheduleProviderNpiFollowups, 15 * 60 * 1000).unref();

  // Set up daily credential expiration watchdog (documents compliance)
  const scheduleCredentialWatchdog = async () => {
    try {
      const CredentialWatchdogService = (await import('./services/credentialWatchdog.service.js')).default;
      await CredentialWatchdogService.run({ expiringWithinDays: 30 });
    } catch (error) {
      // Don't crash if table doesn't exist yet (migration not run)
      if (error.code === 'ER_NO_SUCH_TABLE') {
        console.warn('User compliance documents table not found. Run migration 110_create_user_compliance_documents.sql');
      } else {
        console.error('Error in scheduled credential watchdog:', error);
      }
    }
  };

  // Run immediately on startup (best-effort)
  scheduleCredentialWatchdog();

  // Schedule daily at midnight (reuse same helper)
  setTimeout(() => {
    scheduleCredentialWatchdog();
    setInterval(scheduleCredentialWatchdog, 24 * 60 * 60 * 1000);
  }, getMsUntilMidnight());

  // Background check automation watchdog (reimbursement + renewal reminders)
  const scheduleBackgroundCheckWatchdog = async () => {
    try {
      const BackgroundCheckWatchdogService = (await import('./services/backgroundCheckWatchdog.service.js')).default;
      await BackgroundCheckWatchdogService.run({ reimbursementAfterMonths: 6, renewalWithinDays: 30 });
    } catch (error) {
      if (error.code === 'ER_NO_SUCH_TABLE') {
        console.warn('User compliance documents/notifications tables not found. Run migration 110_create_user_compliance_documents.sql');
      } else {
        console.error('Error in scheduled background check watchdog:', error);
      }
    }
  };

  // Run immediately on startup (best-effort)
  scheduleBackgroundCheckWatchdog();

  // Schedule daily at midnight (reuse same helper)
  setTimeout(() => {
    scheduleBackgroundCheckWatchdog();
    setInterval(scheduleBackgroundCheckWatchdog, 24 * 60 * 60 * 1000);
  }, getMsUntilMidnight());

  // Daily Google Group → school_contacts + PENDING_SETUP school_staff sync for ITSCO.
  // Add-only / idempotent; does not remove members who left groups.
  const scheduleSchoolGroupContactsSync = async () => {
    try {
      if (String(process.env.SCHOOL_GROUP_CONTACTS_SYNC_ENABLED || '1').toLowerCase() === '0') {
        return;
      }
      const { syncSchoolGroupContactsForAgency } = await import(
        './services/unifiedEmail/schoolGroupContactsSync.service.js'
      );
      const result = await syncSchoolGroupContactsForAgency({
        agencySlug: process.env.SCHOOL_GROUP_SYNC_AGENCY_SLUG || 'itsco',
        memberEmail: process.env.SCHOOL_GROUP_SYNC_MEMBER_EMAIL || 'schoolreply@itsco.health',
        alsoSyncInboundRoutes: true,
        createPendingStaff: true
      });
      console.log(
        `[school_group_contacts_sync] matched=${result.groupsMatched || 0} ` +
          `contacts+${result.contactsCreated || 0}/~${result.contactsUpdated || 0} ` +
          `staffPending+${result.staffCreatedPending || 0} assigned+${result.staffAssigned || 0} ` +
          `skippedOtherRole=${result.staffSkippedOtherRole || 0} ` +
          `ticketIntake+${result.ticketIntakeReconcile?.membersAdded || 0} ` +
          `errors=${(result.errors || []).length}`
      );
    } catch (error) {
      console.error('Error in school group contacts sync:', error?.message || error);
    }
  };

  async function reconcileSchoolPostingGrants() {
    try {
      if (!await canRunServerBackgroundTick()) return;
      const { retireStaleSchoolPostingGrants } = await import('./services/affiliatedSchoolEmail.service.js');
      await retireStaleSchoolPostingGrants();
    } catch (error) {
      console.warn('[School posting access] Reconciliation needs review:', error.code || 'reconciliation_failed');
    }
  }
  setInterval(reconcileSchoolPostingGrants, 15 * 60 * 1000).unref();

  // Do not run the full Directory sync on every boot (API-heavy). Once daily at ~4:00 AM.
  setTimeout(() => {
    scheduleSchoolGroupContactsSync();
    setInterval(scheduleSchoolGroupContactsSync, 24 * 60 * 60 * 1000);
  }, getMsUntilMidnight() + (4 * 60 * 60 * 1000));

  // Office scheduling watchdog (materialize horizon + EHR sync + coverage audit).
  // OFF by default — this job has caused Cloud Run 429s / "cooling down" by
  // monopolizing DB connections (especially when local npm run also hit stage).
  // Opt in only: ENABLE_OFFICE_SCHEDULE_WATCHDOG=1
  // When enabled: scheduled once daily at midnight. EHR/ICS calendar matching is
  // also hard-capped to one run per UTC day inside the watchdog (multi-instance safe).
  const officeScheduleWatchdogEnabled = process.env.ENABLE_OFFICE_SCHEDULE_WATCHDOG === '1';

  const scheduleOfficeScheduleWatchdog = async () => {
    if (!officeScheduleWatchdogEnabled) return;
    try {
      const { OfficeScheduleWatchdogService } = await import('./services/officeScheduleWatchdog.service.js');
      await OfficeScheduleWatchdogService.run();
    } catch (error) {
      if (error.code === 'ER_NO_SUCH_TABLE') {
        console.warn('Office schedule tables not found. Run office scheduling migrations.');
      } else {
        console.error('Error in office scheduling watchdog:', error);
      }
    }
  };

  const scheduleSkillBuildersSessionCloseout = async () => {
    try {
      const { runSkillBuildersSessionCloseout } = await import('./services/skillBuildersSessionCloseout.service.js');
      const r = await runSkillBuildersSessionCloseout();
      if (r?.ok && (Number(r.missedMarked) > 0 || Number(r.autoCheckouts) > 0)) {
        console.log('[skill_builders_session_closeout]', r);
      }
    } catch (error) {
      if (error.code === 'ER_NO_SUCH_TABLE' || error.code === 'ER_BAD_FIELD_ERROR') {
        console.warn('Skill Builders session closeout skipped. Run migration 606_skill_builders_session_closeout.sql');
      } else {
        console.error('Error in Skill Builders session closeout:', error);
      }
    }
  };

  // Auto clock-out is OFF by default (staff must clock out themselves).
  // Set ENABLE_AUTO_EMPLOYEE_CLOCK_OUT=1 only if you intentionally want the job.
  const autoEmployeeClockOutEnabled = ['1', 'true', 'yes', 'on'].includes(
    String(process.env.ENABLE_AUTO_EMPLOYEE_CLOCK_OUT || '').trim().toLowerCase()
  );
  if (autoEmployeeClockOutEnabled) {
    const scheduleAutoEmployeeClockOut = async () => {
      try {
        const { runAutoEmployeeClockOut } = await import('./services/autoEmployeeClockOut.service.js');
        const r = await runAutoEmployeeClockOut();
        if (r?.clockedOut?.length) {
          console.log(`[autoEmployeeClockOut] Auto clocked out ${r.clockedOut.length} employee(s):`, r.clockedOut);
        }
      } catch (error) {
        console.error('Error in auto employee clock-out job:', error);
      }
    };
    scheduleAutoEmployeeClockOut();
    setInterval(scheduleAutoEmployeeClockOut, 5 * 60 * 1000);
    console.log('[autoEmployeeClockOut] enabled (ENABLE_AUTO_EMPLOYEE_CLOCK_OUT=1)');
  } else {
    console.log('[autoEmployeeClockOut] OFF (staff clock out at kiosk; set ENABLE_AUTO_EMPLOYEE_CLOCK_OUT=1 to re-enable)');
  }

  // Never run the heavy office watchdog on process startup — only the daily
  // midnight schedule below, and only when explicitly enabled.
  if (officeScheduleWatchdogEnabled) {
    console.log('[watchdog] office schedule job enabled (midnight only; no startup run)');
  } else {
    console.log('[watchdog] office schedule job OFF (set ENABLE_OFFICE_SCHEDULE_WATCHDOG=1 to enable)');
  }
  scheduleSkillBuildersSessionCloseout();

  // Program reminder schedules (runs every 5 minutes)
  const scheduleProgramReminders = async () => {
    try {
      const { processProgramReminderSchedules } = await import('./controllers/programReminderSchedule.controller.js');
      await processProgramReminderSchedules();
    } catch (error) {
      if (error.code === 'ER_NO_SUCH_TABLE') {
        console.warn('Program reminder schedules table not found. Run migration 357_create_program_reminder_schedules.sql');
      } else {
        console.error('Error in program reminder scheduler:', error);
      }
    }
  };

  scheduleProgramReminders();
  setInterval(scheduleProgramReminders, 5 * 60 * 1000);

  // SMS support escalations (runs every 10 minutes)
  const scheduleSmsSupportEscalations = async () => {
    try {
      const SmsSupportEscalationService = (await import('./services/smsSupportEscalation.service.js')).default;
      await SmsSupportEscalationService.runTick();
    } catch (error) {
      const msg = String(error?.message || '');
      const missing =
        error?.code === 'ER_NO_SUCH_TABLE' ||
        msg.includes('sms_thread_escalations');
      if (missing) {
        console.warn('SMS support review tables not found. Apply migrations 427 and 1546.');
      } else {
        console.error('Error in SMS support escalation scheduler:', error);
      }
    }
  };

  scheduleSmsSupportEscalations();
  setInterval(scheduleSmsSupportEscalations, 10 * 60 * 1000);

  // Explicit SUPPORT requests alert immediately; retry unclaimed requests durably.
  let requestedSupportRunning = false;
  const scheduleRequestedSupportAlerts = async () => {
    if (requestedSupportRunning) return;
    requestedSupportRunning = true;
    try {
      const { retryRequestedSupportAlerts } = await import('./services/smsRequestedSupport.service.js');
      await retryRequestedSupportAlerts();
    } catch (error) {
      console.warn('[smsSupportRequest] Worker pending:', error.code || 'alert_failed');
    } finally { requestedSupportRunning = false; }
  };
  scheduleRequestedSupportAlerts();
  setInterval(scheduleRequestedSupportAlerts, 60 * 1000);

  // SMS unanswered auto-replies (runs every 5 minutes)
  const scheduleSmsAutoReplies = async () => {
    try {
      const SmsAutoReplyRuleService = (await import('./services/smsAutoReplyRule.service.js')).default;
      await SmsAutoReplyRuleService.runTick();
      await SmsAutoReplyRuleService.runOooDigestCheck();
    } catch (error) {
      console.error('Error in SMS auto-reply scheduler:', error);
    }
  };

  scheduleSmsAutoReplies();
  setInterval(scheduleSmsAutoReplies, 5 * 60 * 1000);

  // Explicit staff poll closing schedules are finalized at least every minute.
  const scheduleStaffPollClosures = async () => {
    try {
      const { processScheduledStaffPollClosures } = await import('./controllers/companyEvents.controller.js');
      await processScheduledStaffPollClosures();
    } catch (error) { console.error('Error in scheduled staff poll closure:', error.code || 'close_failed'); }
  };
  scheduleStaffPollClosures();
  setInterval(scheduleStaffPollClosures, 60 * 1000);

  // Company event RSVP reminders (runs every 10 minutes)
  const scheduleCompanyEventReminders = async () => {
    try {
      const { processCompanyEventResponseReminders } = await import('./controllers/companyEvents.controller.js');
      await processCompanyEventResponseReminders();
    } catch (error) {
      if (error.code === 'ER_NO_SUCH_TABLE') {
        console.warn('Company event reminder tables not found. Run migrations 414, 415, and 416.');
      } else {
        console.error('Error in company event reminder scheduler:', error);
      }
    }
  };

  scheduleCompanyEventReminders();
  setInterval(scheduleCompanyEventReminders, 10 * 60 * 1000);

  const scheduleEventCheckinReminders = async () => {
    try {
      const { processCompanyEventCheckinReminders } = await import('./services/companyEventCheckinReminder.service.js');
      await processCompanyEventCheckinReminders();
      const {processChildcareReminders}=await import('./services/childcareReminder.service.js');
      await processChildcareReminders();
    } catch (error) { console.error('Event check-in reminders failed:', error.code || error.message); }
  };
  scheduleEventCheckinReminders();
  setInterval(scheduleEventCheckinReminders, 5 * 60 * 1000).unref();

  // Hiring reference reminders + expiry (hourly)
  const scheduleHiringReferenceReminders = async () => {
    try {
      const { runHiringReferenceReminderTick } = await import('./services/hiringReferenceReminder.service.js');
      await runHiringReferenceReminderTick();
    } catch (error) {
      const msg = String(error?.message || '');
      const missing = error?.code === 'ER_NO_SUCH_TABLE' || msg.includes('hiring_reference_requests');
      if (missing) {
        console.warn('Hiring reference requests table not found. Run migration 707_hiring_reference_digital_forms.sql');
      } else {
        console.error('Error in hiring reference reminder scheduler:', error);
      }
    }
  };
  scheduleHiringReferenceReminders();
  const referenceReceiptTick = async () => {
    try { await (await import('./services/hiringReferenceReceipt.service.js')).runReferenceReceiptNotifications(); }
    catch (error) { console.warn('Reference receipt notification worker needs attention', error.code || 'worker_unavailable'); }
  };
  referenceReceiptTick();
  setInterval(referenceReceiptTick, 60 * 1000);
  setInterval(scheduleHiringReferenceReminders, 60 * 60 * 1000);

  const purgeFaxDrafts = async () => {
    try {
      const { purgeExpiredFaxDrafts } = await import('./services/faxIntake.service.js');
      await purgeExpiredFaxDrafts();
    } catch { console.warn('[faxIntake] Draft cleanup unavailable; check migration 1495.'); }
  };
  purgeFaxDrafts();
  setInterval(purgeFaxDrafts, 60 * 60 * 1000).unref();
  let faxReferralRunning = false;
  const faxReferralTick = async () => {
    if (faxReferralRunning || !process.env.NOTIFYRE_BAA_REFERENCE) return;
    faxReferralRunning = true;
    try { await (await import('./services/inboundFaxReferral.service.js')).runFaxReferralInbox(); }
    catch { console.warn('[fax-referral] Worker did not complete the batch.'); }
    finally { faxReferralRunning = false; }
  };
  faxReferralTick();
  setInterval(faxReferralTick, 30_000).unref();

  // Unfinished enrollment form reminders + draft expiry purge (hourly)
  const scheduleUnfinishedEnrollmentReminders = async () => {
    try {
      const { runUnfinishedEnrollmentReminderTick } = await import('./services/intakeUnfinishedReminder.service.js');
      await runUnfinishedEnrollmentReminderTick();
    } catch (error) {
      const msg = String(error?.message || '');
      const missing = error?.code === 'ER_NO_SUCH_TABLE'
        || msg.includes('unfinished_form_reminder')
        || msg.includes('draft_expires_at');
      if (missing) {
        console.warn('Unfinished enrollment reminder tables/columns not found. Run migration 1269_unfinished_digital_form_reminders.sql');
      } else {
        console.error('Error in unfinished enrollment reminder scheduler:', error);
      }
    }
  };
  scheduleUnfinishedEnrollmentReminders();
  setInterval(scheduleUnfinishedEnrollmentReminders, 60 * 60 * 1000);

  let guardianInvitationsRunning = false;
  const checkGuardianInvitations = async () => {
    if (guardianInvitationsRunning) return;
    guardianInvitationsRunning = true;
    try {
      const { runGuardianInvitationDeliveryTick } = await import('./services/coGuardianDelivery.service.js');
      await runGuardianInvitationDeliveryTick();
      const { pollGuardianInvitationBounces } = await import('./services/coGuardianBounce.service.js');
      await pollGuardianInvitationBounces();
      await runGuardianInvitationDeliveryTick();
    } catch { console.warn('Guardian invitation delivery monitor needs attention; check migration and Gmail configuration.'); }
    finally { guardianInvitationsRunning = false; }
  };
  setInterval(checkGuardianInvitations, 5 * 60 * 1000).unref();

  // School assignment/waitlist notices are individual transactional emails.
  const scheduleSchoolClientStatusEmails = async () => {
    try{await (await import('./services/schoolClientStatusEmail.service.js')).sendPendingSchoolClientStatusEmails();}
    catch(error){console.error('Error in school client status email worker:',error?.message || error);}
    try{await (await import('./services/familyIntroductionEmail.service.js')).sendPendingFamilyIntroductions();}
    catch(error){console.error('Error in family introduction email worker:',error?.message || error);}
  };
  scheduleSchoolClientStatusEmails();
  setInterval(scheduleSchoolClientStatusEmails, 60 * 1000);

  // Completion welcomes wait for the school's provisioned group and send once per school.
  const scheduleSchoolWelcomeEmails = async () => {
    try {
      const { sendPendingSchoolOnboardingWelcomes } = await import('./services/schoolOnboardingWelcome.service.js');
      await sendPendingSchoolOnboardingWelcomes();
    } catch (error) {
      console.error('[school-welcome] Worker failed; check migration 1539:', error?.message);
    }
  };
  scheduleSchoolWelcomeEmails();
  setInterval(scheduleSchoolWelcomeEmails, 60 * 1000).unref();

  const scheduleSchoolVisitReminders = async () => {
    try {
      const { runSchoolVisitReminders } = await import('./services/schoolVisitReminder.service.js');
      await runSchoolVisitReminders();
    } catch (error) {
      console.error('School visit reminder worker failed:', error?.message || error);
    }
  };
  scheduleSchoolVisitReminders();
  setInterval(scheduleSchoolVisitReminders, 5 * 60 * 1000);

  const scheduleSchoolClosureNotices = async () => {
    try {
      const { runSchoolClosureNotifications } = await import('./services/schoolClosureNotification.service.js');
      const result = await runSchoolClosureNotifications();
      const held = result.deliveries.filter(delivery => ['blocked', 'held', 'missing_provider_email'].includes(delivery.status));
      if (held.length) console.warn('[school-closure-notices] Deliveries need review:', held.map(delivery => ({ key: delivery.key, status: delivery.status })));
    } catch (error) {
      console.error('[school-closure-notices] Worker failed:', error?.code || 'worker_failed');
    }
  };
  scheduleSchoolClosureNotices();
  setInterval(scheduleSchoolClosureNotices, 5 * 60 * 1000).unref();

  const scheduleHiringNotifications = async () => {
    try { const {runHiringNotifications}=await import('./services/hiringNotification.service.js');await runHiringNotifications(); }
    catch(error){console.warn('[hiring-notifications] Worker unavailable',error.code||error.name);}
  };
  scheduleHiringNotifications();
  setInterval(scheduleHiringNotifications,60 * 1000).unref();

  // Incomplete school-onboarding digests (ITSCO → Rachel Finch, Mon/Wed/Fri ~10:00 America/Denver)
  const scheduleIncompleteOnboardingDigests = async () => {
    try {
      const { runIncompleteOnboardingDigestTick } = await import(
        './services/schoolOnboardingIncompleteDigest.service.js'
      );
      await runIncompleteOnboardingDigestTick();
    } catch (error) {
      const msg = String(error?.message || '');
      const missing =
        error?.code === 'ER_NO_SUCH_TABLE' || msg.includes('school_onboarding_incomplete_digest');
      if (missing) {
        console.warn(
          'Incomplete onboarding digest table not found. Run migration 1468_school_onboarding_incomplete_digest.sql'
        );
      } else {
        console.error('Error in incomplete school onboarding digest scheduler:', error);
      }
    }
  };
  scheduleIncompleteOnboardingDigests();
  setInterval(scheduleIncompleteOnboardingDigests, 5 * 60 * 1000);

  const scheduleSchoolOnboardingReminders = async () => {
    try {
      const {runSchoolOnboardingReminders}=await import('./services/schoolOnboardingReminder.service.js');
      await runSchoolOnboardingReminders();
    } catch(error) { console.warn('[school-onboarding-reminders]',error.code || 'worker_failed'); }
  };
  scheduleSchoolOnboardingReminders();
  setInterval(scheduleSchoolOnboardingReminders,60 * 60 * 1000).unref();

  let ticketAssignmentEmailTickRunning = false;
  const scheduleTicketAssignmentEmails = async () => {
    if (ticketAssignmentEmailTickRunning) return;
    ticketAssignmentEmailTickRunning = true;
    try {
      try {
        const { runSchoolOnboardingWorkflowTickets } = await import('./services/schoolOnboardingWorkflowTickets.service.js');
        await runSchoolOnboardingWorkflowTickets();
      } catch (error) { if (error.code !== 'ER_NO_SUCH_TABLE') console.warn('[school-onboarding-tickets]', error.code || 'worker_failed'); }
      try {
        const { runTicketAssignmentEmails } = await import('./services/ticketAssignmentEmail.service.js');
        await runTicketAssignmentEmails();
      } catch (error) { if (error.code !== 'ER_NO_SUCH_TABLE') console.warn('[ticket-assignment-email]', error.code || 'worker_failed'); }
    } finally { ticketAssignmentEmailTickRunning = false; }
  };
  scheduleTicketAssignmentEmails();
  setInterval(scheduleTicketAssignmentEmails, 5 * 60 * 1000).unref();

  // Daily digest emails (runs every 15 minutes; respects per-user time + opt-in)
  const scheduleDailyDigest = async () => {
    try {
      const DailyDigestService = (await import('./services/dailyDigest.service.js')).default;
      await DailyDigestService.runDailyDigestTick();
    } catch (error) {
      const msg = String(error?.message || '');
      const missing =
        error?.code === 'ER_NO_SUCH_TABLE'
        || msg.includes('daily_digest')
        || msg.includes('user_preferences');
      if (missing) {
        console.warn('Daily digest preferences not found. Run migration 368_add_daily_digest_preferences.sql');
      } else {
        console.error('Error in daily digest scheduler:', error);
      }
    }
  };

  scheduleDailyDigest();
  setInterval(scheduleDailyDigest, 15 * 60 * 1000);

  // The supervised support-email pilot uses a durable per-agency/day claim.
  // Its notice contains only a sign-in link; conversation evidence stays in-app.
  let supportReviewDigestRunning = false;
  let lastSupportGmailReconciliationAt = 0;
  const scheduleSupportReplyReview = async () => {
    if (supportReviewDigestRunning) return;
    supportReviewDigestRunning = true;
    try {
      const { reconcileSupportTicketEmailDeliveries } = await import('./services/supportTicketEmailDeliveryReconcile.service.js');
      await reconcileSupportTicketEmailDeliveries();
      // Enable only after the migration/capture/backfill and synthetic MySQL
      // validation gates. The reader's existing exact reconciliation remains.
      if (process.env.CONVERSA_EMAIL_PROJECTION_WORKER === 'true') {
        try {
          const { drainTicketProjectionWork } = await import('./services/ticketEmailProjectionWork.service.js');
          const result = await drainTicketProjectionWork({ limit: 10 });
          if (result.deferred || result.recordingFailed) console.warn('[conversa-projection]', result);
        } catch (error) { console.warn('[conversa-projection]', error?.code || 'worker_failed'); }
      }
      if (Date.now() - lastSupportGmailReconciliationAt >= 5 * 60 * 1000) {
        lastSupportGmailReconciliationAt = Date.now();
        try {
          const { runSupportTicketGmailReconciliation } = await import('./services/supportTicketGmailReconciliation.service.js');
          await runSupportTicketGmailReconciliation({ limit: 20 });
        } catch (error) {
          if (error?.code !== 'ER_NO_SUCH_TABLE') console.warn('[support-gmail-reconciliation]', error?.code || 'scheduler_failed');
        }
      }
      const { runSupportReplyReviewDigestTick } = await import('./services/supportReplyReview.service.js');
      await runSupportReplyReviewDigestTick();
    } catch (error) {
      if (error?.code !== 'ER_NO_SUCH_TABLE') console.warn('[support-reply-review]', error?.code || 'scheduler_failed');
    } finally { supportReviewDigestRunning = false; }
  };
  scheduleSupportReplyReview();
  setInterval(scheduleSupportReplyReview, 60 * 1000).unref();

  // Recover authenticated callbacks whose exact native identifier arrived later.
  let notifyreReconciliationRunning = false;
  let notifyreReconciliationReadyLogged = false;
  const reconcileNotifyre = async () => {
    if (notifyreReconciliationRunning) return;
    notifyreReconciliationRunning = true;
    try {
      const { reconcilePendingNotifyreDeliveries } = await import('./services/notifyreDeliveryReconciliation.service.js');
      const processed = await reconcilePendingNotifyreDeliveries();
      if (!notifyreReconciliationReadyLogged) {
        console.info(JSON.stringify({ event: 'conversa_notifyre_reconciler_ready',
          buildId: process.env.APP_BUILD_ID, revision: process.env.K_REVISION, processed }));
        notifyreReconciliationReadyLogged = true;
      }
      const { processGuardianSmsFailures } = await import('./services/guardianSmsFailureNotice.service.js');
      await processGuardianSmsFailures();
    } catch (error) {
      console.warn('[notifyre-delivery-reconciliation]', error.code || 'reconciliation_failed');
    } finally {
      notifyreReconciliationRunning = false;
    }
  };
  void reconcileNotifyre();
  setInterval(reconcileNotifyre, 15000).unref();

  // Durable arrival fallback, shared safely across always-on Cloud Run replicas.
  let arrivalTickRunning=false;
  const arrivalTick=async()=>{if(arrivalTickRunning)return;arrivalTickRunning=true;try{const {runOfficeArrivalTick}=await import('./services/officeArrivalNotifications.service.js');await runOfficeArrivalTick();}catch(e){console.warn('[office-arrival]',e.code||'scheduler_error');}finally{arrivalTickRunning=false;}};
  void arrivalTick();
  setInterval(arrivalTick,15_000);

  // Messaging reminders: business-day delay, work addresses for SSO users.
  const scheduleInboxDigest = async () => {
    try {
      const { runInboxDigestTick, runHubSecureUnreadDigestTick } = await import('./services/inboxDigest.service.js');
      const { withMessagingJobLock } = await import('./services/messagingJobLock.service.js');
      await withMessagingJobLock('message-reminders', async () => {
        await runInboxDigestTick();
        await runHubSecureUnreadDigestTick();
      });
    } catch (error) {
      const msg = String(error?.message || '');
      const missing =
        error?.code === 'ER_NO_SUCH_TABLE'
        || msg.includes('user_communication_prefs')
        || msg.includes('communication_conversations');
      if (missing) {
        console.warn('Inbox digest tables missing. Run migration 1311_unified_inbox_phase2_personal_mailboxes.sql');
      } else {
        console.error('Error in inbox digest scheduler:', error);
      }
    }
  };
  scheduleInboxDigest();
  setInterval(scheduleInboxDigest, 60 * 1000);

  // Optional school contact plans: committed demo assignments, consented
  // follow-ups, and unanswered guardian reply reminders. Database claims protect
  // every delivery across instances; all pilot email goes to the test inbox.
  let schoolContactAutomationBusy = false;
  const schoolContactAutomationTick = async () => {
    if (schoolContactAutomationBusy) return;
    schoolContactAutomationBusy = true;
    try {
      if (!await canRunServerBackgroundTick()) return;
      const {syncSchoolContactWorkReplies}=await import('./services/schoolContactReplyRouting.service.js');
      await syncSchoolContactWorkReplies();
      const { processSchoolContactAutomation } = await import('./services/schoolContactAutomation.service.js');
      await processSchoolContactAutomation();
    } catch (error) {
      if (error.code !== 'ER_NO_SUCH_TABLE') console.warn('[School contact plans]', error.code || 'tick_failed');
    } finally { schoolContactAutomationBusy = false; }
  };
  void schoolContactAutomationTick();
  setInterval(schoolContactAutomationTick, 60_000).unref();

  // Client assignment: branded email 24h after in-app notify if still unread
  const scheduleClientAssignmentFollowups = async () => {
    try {
      const { processClientAssignmentFollowupEmails } = await import(
        './services/clientAssignmentFollowupEmail.service.js'
      );
      await processClientAssignmentFollowupEmails();
    } catch (error) {
      const msg = String(error?.message || '');
      if (error?.code === 'ER_BAD_FIELD_ERROR' || msg.includes('email_followup_sent_at')) {
        console.warn('Client assignment follow-up column missing. Run migration 1408_client_assigned_email_followup.sql');
      } else {
        console.error('Error in client assignment follow-up scheduler:', error);
      }
    }
  };
  scheduleClientAssignmentFollowups();
  setInterval(scheduleClientAssignmentFollowups, 15 * 60 * 1000);

  // Release held school/staff conversations + escalate intent reviews
  const scheduleCommPolicyTicks = async () => {
    try {
      const { runConversationReleaseTick } = await import('./services/senderTrust.service.js');
      await runConversationReleaseTick();
    } catch (error) {
      if (error?.code !== 'ER_BAD_FIELD_ERROR' && error?.code !== 'ER_NO_SUCH_TABLE') {
        console.error('Error in conversation release tick:', error);
      }
    }
    try {
      const { runUnknownSenderReclassificationTick } = await import('./services/senderTrust.service.js');
      await runUnknownSenderReclassificationTick();
    } catch (error) {
      console.error('Error in unknown sender reclassification tick:', error?.code || error?.message);
    }
    try {
      const { runIntentReviewEscalationTick } = await import('./services/emailAutomation.service.js');
      await runIntentReviewEscalationTick();
    } catch (error) {
      if (error?.code !== 'ER_NO_SUCH_TABLE') {
        console.error('Error in intent review tick:', error);
      }
    }
  };
  scheduleCommPolicyTicks();
  setInterval(scheduleCommPolicyTicks, 5 * 60 * 1000);

  // Clear same-day temporary presence (Out for the Day / Available · Logged out) after midnight
  const schedulePresenceExpiryTick = async () => {
    try {
      const UserPresenceStatus = (await import('./models/UserPresenceStatus.model.js')).default;
      await UserPresenceStatus.clearExpiredTimedAwayStatuses();
    } catch (error) {
      if (error?.code !== 'ER_NO_SUCH_TABLE' && error?.code !== 'ER_BAD_FIELD_ERROR') {
        console.error('Error in presence expiry tick:', error);
      }
    }
  };
  schedulePresenceExpiryTick();
  setInterval(schedulePresenceExpiryTick, 5 * 60 * 1000);

  // Explicitly enabled ITSCO data hygiene; counts are logged without client PII.
  if(process.env.CLIENT_TOTALS_HYGIENE_ENABLED==='true') {
    let totalsHygieneBusy=false;
    const reconcileTotals=async()=>{
      if(totalsHygieneBusy)return;
      totalsHygieneBusy=true;
      try {
        const {canRunSchedulingMaintenance}=await import('./services/schedulingWorkerGate.js');
        if(!(await canRunSchedulingMaintenance()))return;
        const {reconcileClientTotals,CLIENT_TOTALS_AUTOMATION}=await import('./services/clientTotalsHygiene.service.js');
        const {default:db}=await import('./config/database.js');
        const {default:clinicalDb}=await import('./config/clinicalDatabase.js');
        const result=await reconcileClientTotals({db,clinicalDb,identity:CLIENT_TOTALS_AUTOMATION,agencyId:2});
        console.log('[Client totals hygiene]',JSON.stringify(result));
      }catch(error){console.warn('[Client totals hygiene]',error.code||'evidence_unavailable');}
      finally{totalsHygieneBusy=false;}
    };
    void reconcileTotals();
    setInterval(reconcileTotals,60*60*1000).unref();
  }

  // Keep chart attribution recoverable even if an inbound request's filing hook failed.
  let clientFilingBusy = false;
  const reconcileClientFiling = async () => {
    if (clientFilingBusy) return;
    clientFilingBusy = true;
    try {
      const {reconcileClientEmailFiling} = await import('./services/clientConversationRecord.service.js');
      await reconcileClientEmailFiling({limit:50});
      const {reconcileParentContacts}=await import('./services/parentContact.service.js');
      await reconcileParentContacts({limit:50});
    } catch (e) { console.warn('[Client communication filing retry]', e.code || 'failed'); }
    finally { clientFilingBusy = false; }
  };
  setInterval(reconcileClientFiling, 60_000).unref();

  // Durable, grouped portal document notifications; guarded per channel in the database.
  let clinicalFormNotificationsBusy=false;
  const flushClinicalFormNotifications=async()=>{
    if(clinicalFormNotificationsBusy)return;
    clinicalFormNotificationsBusy=true;
    try{const {processClinicalFormNotifications}=await import('./services/safetyPlans/notifications.js');await processClinicalFormNotifications();
      const {fileSignedReleaseContacts}=await import('./services/safetyPlans/releaseFiling.js');await fileSignedReleaseContacts();
    }
    catch(error){console.warn('[Clinical form notification queue]',error.code||'retry_pending');}
    finally{clinicalFormNotificationsBusy=false;}
  };
  setInterval(flushClinicalFormNotifications,60_000).unref();

  let bonusEmailsBusy = false;
  const sendPendingBonusEmails = async () => {
    if (bonusEmailsBusy) return;
    bonusEmailsBusy = true;
    try {
      if (!await canRunServerBackgroundTick()) return;
      const { default: bonusEmails } = await import('./services/payrollBonusNotifications.service.js');
      await bonusEmails.tick();
      const { default: timeClaimEmails } = await import('./services/payrollTimeClaimNotifications.service.js');
      await timeClaimEmails.tick();
    } catch (error) {
      if (error.code !== 'ER_NO_SUCH_TABLE') console.warn('[Payroll bonus emails]', error.code || 'retry_pending');
    } finally { bonusEmailsBusy = false; }
  };
  setInterval(sendPendingBonusEmails, 60_000).unref();

  // Unified Inbox scheduled / undo-delayed outbound email + Hub secure/SMS queue
  const scheduleUnifiedOutbound = async () => {
    try {
      const { processScheduledOutboundSends } = await import('./services/unifiedInbox.service.js');
      await processScheduledOutboundSends({ limit: 40 });
    } catch (error) {
      const msg = String(error?.message || '');
      const missing =
        error?.code === 'ER_NO_SUCH_TABLE'
        || error?.code === 'ER_BAD_FIELD_ERROR'
        || msg.includes('scheduled_send_at')
        || msg.includes('communication_messages');
      if (missing) {
        console.warn('Unified scheduled-send columns missing. Run migration 1312_unified_inbox_phase3.sql');
      } else {
        console.error('Error in unified outbound scheduler:', error);
      }
    }
    try {
      const { processHubMessageQueue } = await import('./controllers/messagesHub.controller.js');
      await processHubMessageQueue({ limit: 40 });
    } catch (error) {
      if (error?.code !== 'ER_NO_SUCH_TABLE' && error?.code !== 'ER_BAD_FIELD_ERROR') {
        console.error('Error in hub message queue:', error);
      }
    }
  };
  scheduleUnifiedOutbound();
  let hubQueueFlushInFlight = false;
  setInterval(async () => {
    if (hubQueueFlushInFlight) return;
    hubQueueFlushInFlight = true;
    try {
      await scheduleUnifiedOutbound();
    } finally {
      hubQueueFlushInFlight = false;
    }
  }, 10 * 1000);

  // App invitations and configurable join reminders. A one-minute tick must fit
  // inside the three-minute delivery window; prevent overlapping local workers.
  let meetingReservationsInFlight = false;
  const meetingReservationTick = async () => {
    if (meetingReservationsInFlight) return;
    meetingReservationsInFlight = true;
    try { await (await import('./services/meetingReservationDelivery.service.js')).meetingReservationDelivery.process(); }
    catch (error) { console.warn('[Meeting reservations] Worker unavailable:', error.code || 'error'); }
    finally { meetingReservationsInFlight = false; }
  };
  void meetingReservationTick();
  setInterval(meetingReservationTick, 60 * 1000).unref();

  let joinReminderInFlight = false;
  const scheduleJoinReminder = async () => {
    if (joinReminderInFlight) return;
    joinReminderInFlight = true;
    try {
      const { runJoinReminderTick } = await import('./services/joinReminder.service.js');
      await runJoinReminderTick();
      const { sendConfiguredMeetingReminders } = await import('./services/meetingConfiguredReminders.service.js');
      await sendConfiguredMeetingReminders();
      const { sendSupervisionDayAheadReminders } = await import('./services/supervisionEmail.service.js');
      await sendSupervisionDayAheadReminders();
      const { forwardUnreadSupervisionReplies } = await import('./services/supervisionEmailReplies.service.js');
      await forwardUnreadSupervisionReplies();
      await (await import('./services/priorityEventEmail.service.js')).retryPriorityEventInboxCopies();

    } catch (error) {
      const msg = String(error?.message || '');
      const missing =
        error?.code === 'ER_NO_SUCH_TABLE' ||
        error?.code === 'ER_BAD_FIELD_ERROR' ||
        msg.includes('join_reminder');
      if (missing) {
        console.warn('Meeting notification schema missing. Apply pending migrations (including 1473).');
      } else {
        console.error('Error in join reminder scheduler:', error);
      }
    } finally { joinReminderInFlight = false; }
  };

  scheduleJoinReminder();
  setInterval(scheduleJoinReminder, 60 * 1000);

  // Invitation backfills must not delay time-sensitive reminders.
  let meetingInvitationsInFlight = false;
  const scheduleMeetingInvitations = async () => {
    if (meetingInvitationsInFlight) return;
    meetingInvitationsInFlight = true;
    try {
      const { sendDueMeetingInvitations } = await import('./services/meetingInvitations.service.js');
      try { await (await import('./services/emptyTrainingCancellation.service.js')).cancelEmptyTrainingSessions(); }
      catch (error) { console.warn('[Training auto-cancellation]',error.code || 'worker_failed'); }
      await sendDueMeetingInvitations();
      try{await (await import('./services/transitionMeetingSequenceLive.service.js')).processTransitionSequence();}
      catch(error){if(error.code!=='ER_NO_SUCH_TABLE')console.warn('[Transition sequence] Review needed',error.code||error.status||'dispatch_failed');}
      try{await (await import('./services/transitionAccessNotice.service.js')).processTransitionAccessNotices();}
      catch(error){console.warn('[Transition access notice] Review needed',error.code||'dispatch_failed');}
      const { sendDueMeetingChanges } = await import('./services/meetingScheduleChanges.service.js');
      await sendDueMeetingChanges();
    } catch (error) { console.warn('[Meeting invitations] Worker failed', error.code || 'unknown'); }
    finally { meetingInvitationsInFlight = false; }
  };
  scheduleMeetingInvitations();
  const summaryTick = async () => {
    try { await (await import('./services/meetingSummaryJobs.service.js')).processMeetingSummaryJobs(); }
    catch (error) { console.warn('[meetingSummaryJobs] worker unavailable:', error?.code || 'error'); }
    try { await (await import('./services/meetingFollowup.service.js')).processMeetingFollowups(); }
    catch (error) { console.warn('[meetingFollowup] worker unavailable:', error?.code || 'error'); }
  };
  void summaryTick();
  setInterval(summaryTick, 30000).unref();
  setInterval(scheduleMeetingInvitations, 60 * 1000);

  let officeEmailInFlight = false;
  const officeEmailTick = async () => {
    if (officeEmailInFlight) return;
    officeEmailInFlight = true;
    try { await (await import('./services/officeRequestEmails.service.js')).sendDueOfficeRequestEmails(); }
    catch (error) { console.warn('[office emails] Worker unavailable', error.code || 'error'); }
    finally { officeEmailInFlight = false; }
  };
  void officeEmailTick();
  setInterval(officeEmailTick, 60000).unref();

  let outreachRejectionInFlight = false;
  const outreachRejectionTick = async () => {
    if (outreachRejectionInFlight) return;
    outreachRejectionInFlight = true;
    try { await (await import('./services/unsolicitedOutreach.service.js')).sendQueuedOutreachRejections(); }
    catch (error) { console.warn('[outreach notices] Worker unavailable', error.code || 'error'); }
    finally { outreachRejectionInFlight = false; }
  };
  void outreachRejectionTick();
  setInterval(outreachRejectionTick, 60000).unref();

  let meetingExpiryInFlight = false;
  const closeEmptyPastMeetings = async () => {
    if (meetingExpiryInFlight) return;
    meetingExpiryInFlight = true;
    try {
      const { expireEmptyMeetings } = await import('./services/meetingExpiry.service.js');
      await expireEmptyMeetings();
    } catch (error) { console.warn('[Meeting expiration] Worker failed', error.code || 'unknown'); }
    finally { meetingExpiryInFlight = false; }
  };
  closeEmptyPastMeetings();
  setInterval(closeEmptyPastMeetings, 5 * 60 * 1000);

  let recurringWindowRunning = false;
  let lastRecurringWindowSweep = 0;
  const recurringWindowTick = async () => {
    if (recurringWindowRunning || Date.now() - lastRecurringWindowSweep < 24 * 60 * 60 * 1000) return;
    recurringWindowRunning = true;
    try {
      const { canRunSchedulingMaintenance } = await import('./services/schedulingWorkerGate.js');
      if (!(await canRunSchedulingMaintenance())) return;
      const service = await import('./services/recurringScheduleWindow.service.js');
      const result = await service.maintainRecurringScheduleWindow();
      if (!result?.skipped) lastRecurringWindowSweep = Date.now();
    } catch (error) { console.warn('[Recurring schedule window] Retry pending', error.code || 'error'); }
    finally { recurringWindowRunning = false; }
  };
  // A daily idempotent sweep keeps weekly occurrences topped up as their date
  // enters the rolling year, without a weekly burst of invitation messages.
  void recurringWindowTick();
  // A candidate starts before promotion. Retry ownership promptly after it becomes
  // live, while retaining one successful materialization sweep per day.
  setInterval(recurringWindowTick, 5 * 60 * 1000).unref();
  let recurringCalendarRunning=false;
  let ownedOfficeBookingRunning = false;
  const ownedOfficeBookingTick = async () => {
    if (ownedOfficeBookingRunning) return;
    ownedOfficeBookingRunning = true;
    try {
      const { canRunSchedulingMaintenance } = await import('./services/schedulingWorkerGate.js');
      if (await canRunSchedulingMaintenance()) await (await import('./services/ownedOfficeSessionJobs.service.js')).processOwnedOfficeSessionJobs();
    } catch (error) { console.warn('[Owned office booking] Retry pending', error.code || 'error'); }
    finally { ownedOfficeBookingRunning = false; }
  };
  setTimeout(ownedOfficeBookingTick, 5000).unref();
  setInterval(ownedOfficeBookingTick, 5000).unref();
  let appointmentBookingRunning=false;
  const appointmentBookingTick=async()=>{
    if(appointmentBookingRunning)return;appointmentBookingRunning=true;
    try{const {canRunSchedulingMaintenance}=await import('./services/schedulingWorkerGate.js');if(await canRunSchedulingMaintenance())await(await import('./services/appointmentBookingJobs.service.js')).appointmentBookingJobs.processPending();}
    catch(error){console.warn('[Appointment booking] Review pending',error.code||'error');}
    finally{appointmentBookingRunning=false;}
  };
  setTimeout(appointmentBookingTick,1000).unref();setInterval(appointmentBookingTick,3000).unref();
  let virtualRoomMaintenanceRunning=false;
  const virtualRoomMaintenanceTick=async()=>{
    if(virtualRoomMaintenanceRunning)return;
    virtualRoomMaintenanceRunning=true;
    try{
      const {canRunSchedulingMaintenance}=await import('./services/schedulingWorkerGate.js');
      if(await canRunSchedulingMaintenance()){
        const result=await(await import('./services/appointmentVirtualRoomMaintenance.service.js')).prepareUpcomingAppointmentRooms();
        if(result.failed)console.warn('[Appointment rooms] Preparation needs retry',{failed:result.failed});
      }
    }catch(error){console.warn('[Appointment rooms] Retry pending',error.code||'error');}
    finally{virtualRoomMaintenanceRunning=false;}
  };
  setTimeout(virtualRoomMaintenanceTick,15000).unref();
  setInterval(virtualRoomMaintenanceTick,60000).unref();
  let guardianCancellationRunning=false;
  const guardianCancellationTick=async()=>{
    if(guardianCancellationRunning)return;
    guardianCancellationRunning=true;
    try {
      const {canRunSchedulingMaintenance}=await import('./services/schedulingWorkerGate.js');
      if(await canRunSchedulingMaintenance()){
        await(await import('./services/guardianServiceCancellation.service.js')).guardianServiceCancellations.processPending();
        await(await import('./services/appointmentSeriesCancellation.service.js')).appointmentSeriesCancellations.processPending();
      }
    }catch(error){console.warn('[Guardian cancellation] Retry pending',error.code||'error');}
    finally{guardianCancellationRunning=false;}
  };
  setTimeout(guardianCancellationTick,5000).unref();
  setInterval(guardianCancellationTick,5000).unref();
  const recurringCalendarTick=async()=>{
    if(recurringCalendarRunning)return;
    recurringCalendarRunning=true;
    try {
      const { canRunSchedulingMaintenance } = await import('./services/schedulingWorkerGate.js');
      if (await canRunSchedulingMaintenance()) await (await import('./services/recurringScheduleWindow.service.js')).syncRecurringCalendars();
    }
    catch(error) { console.warn('[Recurring calendars] Retry pending',error.code || 'error'); }
    finally { recurringCalendarRunning=false; }
  };
  // Drain old calendar-copy removals in bounded batches, independently of the
  // daily materialization sweep. A failed copy never holds up app scheduling.
  setInterval(recurringCalendarTick,5*60*1000).unref();
  const clientTerminationTick = createClientTerminationWorkerTick({
    canRun: async () => (await import('./services/schedulingWorkerGate.js')).canRunClientTerminationMaintenance(),
    processPending: async () => (await import('./services/clientScheduleTermination.service.js')).processPendingClientScheduleTerminations()
  });
  void clientTerminationTick();
  setInterval(clientTerminationTick, 60 * 1000).unref();
  let providerOffboardingRunning = false;
  const providerOffboardingTick = async () => {
    if (providerOffboardingRunning) return;
    providerOffboardingRunning = true;
    try { await (await import('./services/providerOffboarding.service.js')).processPendingProviderOffboarding(); }
    catch (error) { console.warn('[provider offboarding] Worker failed', error.code || 'CLEANUP_FAILED'); }
    finally { providerOffboardingRunning = false; }
  };
  void providerOffboardingTick();
  setInterval(providerOffboardingTick, 60 * 1000).unref();


  // Cloud Run has always-allocated CPU and minimum instances. Row locks protect
  // Secure comments use this existing process, with a durable recipient outbox.
  // Transport claims prevent duplicate/uncertain-send retries across replicas.
  let secureSessionCommentTickRunning = false;
  const secureSessionCommentTick = async () => {
    if (secureSessionCommentTickRunning) return;
    secureSessionCommentTickRunning = true;
    try { await (await import('./services/secureSessionCommentNotifications.service.js')).sessionCommentNotificationWorker.tick(); }
    catch (error) { console.warn('[secure-session-comments] Notification worker needs review', { code:error.code === 'ER_NO_SUCH_TABLE' ? 'schema_not_ready' : 'worker_unavailable' }); }
    finally { secureSessionCommentTickRunning = false; }
  };
  setTimeout(secureSessionCommentTick, 10000).unref();
  setInterval(secureSessionCommentTick, 60000).unref();

  let sessionNotificationsRunning=false;
  const sessionNotificationTick=async()=>{
    if(sessionNotificationsRunning)return;sessionNotificationsRunning=true;
    try{await(await import('./services/sessionNotificationWorker.service.js')).runSessionNotificationTick();}
    catch(error){console.warn('[session-notifications] Delivery needs review',error.code||'worker_failed');}
    finally{sessionNotificationsRunning=false;}
  };
  setTimeout(sessionNotificationTick,15000).unref();
  setInterval(sessionNotificationTick,15000).unref();

  // The synthetic tenant retains its independently bounded QA worker.
  let qaSessionNotificationsRunning = false;
  const qaSessionNotificationTick = async () => {
    if (qaSessionNotificationsRunning) return;
    qaSessionNotificationsRunning = true;
    try { await (await import('./services/qaSessionNotificationWorker.service.js')).runQaSessionNotificationTick(); }
    catch (error) { console.warn('[qa-session-notifications] Delivery needs review:', error.code || error.message); }
    finally { qaSessionNotificationsRunning = false; }
  };
  setTimeout(qaSessionNotificationTick, 60000).unref();
  setInterval(qaSessionNotificationTick, 60000).unref();

  // Explicit one-session guardian audit subscriptions; shared DB locks prevent duplicate sends.
  let portalActivityWatchRunning = false;
  const portalActivityWatchTick = async () => {
    if (portalActivityWatchRunning) return;
    portalActivityWatchRunning = true;
    try { await (await import('./services/portalActivityWatch.service.js')).runPortalActivityWatches(); }
    catch (error) { console.warn('[portal activity watches]',error.code || 'WORKER_FAILED'); }
    finally { portalActivityWatchRunning = false; }
  };
  setTimeout(portalActivityWatchTick,15000).unref();
  setInterval(portalActivityWatchTick,30000).unref();

  // Session documentation Notes tasks (~5 min before booked clinical sessions)
  const scheduleSessionDocTasks = async () => {
    try {
      const { runSessionDocumentationTaskTick } = await import(
        './services/sessionDocumentationTask.service.js'
      );
      const result = await runSessionDocumentationTaskTick();
      if (Number(result?.created || 0) > 0) {
        console.info('[session-doc-tasks] created:', result.created);
      }
      const { openDueSessionClaims } = await import('./services/sessionClaimWindow.service.js');
      const opened = await openDueSessionClaims();
      if (Number(opened?.opened || 0) > 0) console.info('[session-claim] opened:', opened.opened);
    } catch (error) {
      const msg = String(error?.message || '');
      const missing =
        error?.code === 'ER_NO_SUCH_TABLE' ||
        error?.code === 'ER_BAD_FIELD_ERROR' ||
        msg.includes('session_note_task');
      if (missing) {
        console.warn('Session note task tables missing. Run migration 1303_session_note_tasks.sql');
      } else {
        console.error('Error in session documentation task scheduler:', error);
      }
    }
  };
  const checkRecordsRequests = async () => {
    try { await (await import('./services/recordsRequests/service.js')).runFollowUpTick(); }
    catch (error) { console.warn('[auricwell-records] Follow-up job unavailable:', error.code || 'job_failed'); }
  };
  checkRecordsRequests();
  setInterval(checkRecordsRequests, 15 * 60 * 1000);
  const checkProviderOpenings = async () => {
    try { const {runProviderAvailabilityReminderTick}=await import('./services/providerAvailabilityReminders.service.js'); await runProviderAvailabilityReminderTick(); }
    catch(e) { console.warn('[availability-reminders]', e.code || e.message); }
  };
  checkProviderOpenings();
  setInterval(checkProviderOpenings, 15 * 60 * 1000);
  let goalProgressRunning = false;
  const checkGoalProgress = async () => {
    if (goalProgressRunning) return;
    goalProgressRunning = true;
    try { await (await import('./services/treatmentGoalProgress.service.js')).runTreatmentGoalProgressNotifications(); }
    catch (error) { console.warn('[goal-progress-notifications] Delivery worker unavailable', error.code || 'job_failed'); }
    finally { goalProgressRunning = false; }
  };
  setTimeout(checkGoalProgress, 30 * 1000).unref();
  setInterval(checkGoalProgress, 60 * 1000).unref();
  let providerWaitlistRunning = false;
  const checkProviderWaitlists = async () => {
    if (providerWaitlistRunning || process.env.PROVIDER_WAITLIST_REMINDERS_ENABLED === 'false') return;
    providerWaitlistRunning = true;
    try {
      // Inbox reminders and email deliveries have independent durable deduplication.
      const jobs = await Promise.allSettled([
        import('./services/providerEnrollmentWaitlist.service.js').then(service => service.runProviderWaitlistStaffReminders()),
        import('./services/providerWaitlistEmail.service.js').then(service => service.runProviderWaitlistEmailTick())
      ]);
      for (const job of jobs) {
        if (job.status === 'rejected') console.warn('[provider-waitlist-reminders]', job.reason?.code || 'REMINDER_FAILED');
        else if (job.value?.retry || job.value?.held || job.value?.review) console.warn('[provider-waitlist-reminders] Delivery follow-up needed', {
          retry: job.value.retry || 0, held: job.value.held || 0, review: job.value.review || 0
        });
      }
    } finally { providerWaitlistRunning = false; }
  };
  // Leave startup capacity for provider schedules; weekly due dates are checked hourly.
  setTimeout(checkProviderWaitlists, 60 * 1000).unref();
  setInterval(checkProviderWaitlists, 60 * 60 * 1000).unref();
  scheduleSessionDocTasks();
  setInterval(scheduleSessionDocTasks, 60 * 1000);

  const scheduleSupervisionSignupAutoCancel = async () => {
    try {
      const { runSupervisionSignupAutoCancelTick } = await import('./services/supervisionSignupAutoCancel.service.js');
      const result = await runSupervisionSignupAutoCancelTick();
      if (Number(result?.cancelled || 0) > 0) {
        console.info('[supervision-signup-auto-cancel] cancelled sessions:', result.cancelled);
      }
    } catch (error) {
      console.error('Error in supervision signup auto-cancel scheduler:', error);
    }
  };
  scheduleSupervisionSignupAutoCancel();
  setInterval(scheduleSupervisionSignupAutoCancel, 5 * 60 * 1000);

  const syncStaffMailGroup = async () => {
    try { const { tickStaffMailGroup } = await import('./services/staffMailGroup.service.js'); await tickStaffMailGroup(); }
    catch (e) { console.error('[staff-mail-group] reconciliation failed:', e?.message || e); }
  };
  setTimeout(syncStaffMailGroup, 45_000);
  setInterval(syncStaffMailGroup, 60_000);

  // Inbound email (poll unprocessed deliveries every 30 seconds)
  // Processes school group mail → support tickets / reinit intake when configured.
  let inboundEmailAgentRunning = false;
  const scheduleInboundEmailAgent = async () => {
    if (inboundEmailAgentRunning) {
      console.warn('[EmailAgent] previous run still in progress; skipping tick');
      return;
    }
    inboundEmailAgentRunning = true;
    try {
      const { runInboundEmailAgentOnce } = await import('./services/unifiedEmail/inboundEmailAgent.service.js');
      const maxMessages = Math.min(10, Math.max(1, Number(process.env.EMAIL_AGENT_MAX_MESSAGES) || 10));
      const { withMessagingJobLock } = await import('./services/messagingJobLock.service.js');
      const { claimGmailInboundPoll } = await import('./services/unifiedEmail/gmailTrafficGuard.js');
      const { getImpersonatedUser } = await import('./services/unifiedEmail/gmailClient.js');
      const result = await withMessagingJobLock('inbound', async () => {
        if(!await claimGmailInboundPoll(getImpersonatedUser()))return {skipped:'mailbox_cooldown_or_poll_not_due'};
        return runInboundEmailAgentOnce({ maxMessages });
      });
      const scanned = Number(result?.scanned || 0);
      if (scanned > 0) {
        console.info('[EmailAgent] tick:', result);
      }
    } catch (error) {
      const msg = String(error?.message || error || '');
      const notConfigured =
        msg.includes('GMAIL_IMPERSONATE_USER') ||
        msg.includes('GOOGLE_WORKSPACE_IMPERSONATE_USER') ||
        msg.includes('service account') ||
        msg.includes('credentials') ||
        msg.includes('ENOENT');
      if (notConfigured) {
        console.warn('[EmailAgent] skipped (Gmail not fully configured):', msg);
      } else {
        if(['GMAIL_MAILBOX_THROTTLED','GMAIL_MAILBOX_BUSY','EMAIL_SENDER_TEMPORARY'].includes(error.code))console.info('[EmailAgent] deferred until',new Date(error.retryAt).toISOString());
        else console.error('[EmailAgent] scheduler error:', error?.code || 'inbound_failed');
      }
    } finally {
      inboundEmailAgentRunning = false;
    }
  };

  // Delay first run slightly so startup migrations/health settle first.
  setTimeout(() => {
    scheduleInboundEmailAgent();
    setInterval(scheduleInboundEmailAgent, 30 * 1000);
  }, 30 * 1000);

  // Year-award eligibility: agency administrator inbox notices, deduped in SQL.
  const yearAwardTick = async () => {
    try {
      const { runEmployeeAwardTick } = await import('./services/employeeAwardNotifications.service.js');
      await runEmployeeAwardTick();
    } catch (error) { console.warn('[year-awards]', error.code || error.message); }
  };
  setTimeout(yearAwardTick, 60_000).unref();
  setInterval(yearAwardTick, 60 * 60 * 1000).unref();

  // Agency birthday/anniversary automation (runs hourly; deduped per agency/day/type)
  const scheduleAgencyAnnouncementAutomation = async () => {
    try {
      const AgencyAnnouncementAutomationService = (await import('./services/agencyAnnouncementAutomation.service.js')).default;
      await AgencyAnnouncementAutomationService.runDailyTick();
    } catch (error) {
      const msg = String(error?.message || '');
      const missing =
        error?.code === 'ER_NO_SUCH_TABLE' ||
        error?.code === 'ER_BAD_FIELD_ERROR' ||
        msg.includes('agency_announcements') ||
        msg.includes('agency_announcement_automation_runs');
      if (missing) {
        console.warn('Agency announcement automation tables not found. Run migrations 421 and 422.');
      } else {
        console.error('Error in agency announcement automation scheduler:', error);
      }
    }
  };

  scheduleAgencyAnnouncementAutomation();
  setInterval(scheduleAgencyAnnouncementAutomation, 60 * 60 * 1000);

  // Schedule daily at midnight
  setTimeout(() => {
    scheduleOfficeScheduleWatchdog();
    setInterval(scheduleOfficeScheduleWatchdog, 24 * 60 * 60 * 1000);
    scheduleSkillBuildersSessionCloseout();
    setInterval(scheduleSkillBuildersSessionCloseout, 24 * 60 * 60 * 1000);
  }, getMsUntilMidnight());

// Routine new-balance notifications are independent of automatic charging.
let balanceNotificationsRunning = false;
const balanceNotificationTimer = setInterval(async () => {
  if (balanceNotificationsRunning) return;
  balanceNotificationsRunning = true;
  try {
    const { sendPendingBalanceNotifications } = await import('./services/familyLedger/balanceNotifications.js');
    const { reconcileCopayCredits } = await import('./services/familyLedger/copayCredits.js');
    const { sendPendingReceiptEmails } = await import('./services/familyLedger/receiptEmails.js');
    await reconcileCopayCredits();
    await sendPendingReceiptEmails();
    const outcomes = await sendPendingBalanceNotifications();
    for (const outcome of outcomes) if (outcome.status !== 'sent') console.warn('[guardian billing notifications]', outcome.agencyId, outcome.status);
  } catch (error) { console.warn('[guardian billing notifications] Needs review', error.code || 'delivery_configuration'); }
  finally { balanceNotificationsRunning = false; }
}, 5 * 60 * 1000);
balanceNotificationTimer.unref();

// Insurance-card follow-ups are reviewed staff tasks; no background email dispatcher.

// Automatic billing is tenant opt-in. This worker never sends collection emails.
if (process.env.FAMILY_BILLING_AUTOMATION_ENABLED === 'true') {
  let familyBillingTickRunning = false;
  const tickFamilyBilling = async () => {
    if (familyBillingTickRunning) return;
    familyBillingTickRunning = true;
    try {
      const {runFamilyBillingAutomation}=await import('./services/familyLedger/automation.js');
      const results=await runFamilyBillingAutomation();
      for(const result of results)if(result.error)console.warn('[familyBilling] Agency',result.agencyId,'needs billing review');
    } catch { console.warn('[familyBilling] Automation failed; check migration and encryption configuration'); }
    finally { familyBillingTickRunning = false; }
  };
  const familyBillingTimer=setInterval(tickFamilyBilling,15*60*1000);
  familyBillingTimer.unref();
}

if (process.env.BANK_FEEDS_ENABLED === 'true') {
  let bankFeedTickRunning = false;
  const timer = setInterval(async () => {
    if (bankFeedTickRunning) return;
    bankFeedTickRunning = true;
    try { const { runBankFeedSync } = await import('./services/bankFeed.service.js'); await runBankFeedSync(); }
    catch { console.warn('[bank feeds] Worker needs configuration or migration review'); }
    finally { bankFeedTickRunning = false; }
  }, 5 * 60 * 1000);
  timer.unref();
}

// Requests are persisted and budgeted before transmission; replicas share quotas.
if (process.env.CLAIM_MD_ELIGIBILITY_AUTOMATION_ENABLED === 'true' || process.env.CLAIM_MD_INTAKE_ELIGIBILITY_ENABLED === 'true') {
  let eligibilityTickRunning=false;
  const timer=setInterval(async()=>{
    if(eligibilityTickRunning)return;
    eligibilityTickRunning=true;
    try {
      const {runIntakeEligibilityJobs}=await import('./services/intakeEligibility.service.js');await runIntakeEligibilityJobs();
      const {runEligibilityAutomation}=await import('./services/eligibilityAutomation.service.js');await runEligibilityAutomation();
    }
    catch {console.warn('[eligibility] Worker needs configuration or migration review');}
    finally {eligibilityTickRunning=false;}
  },5*60*1000);
  timer.unref();
}

// Metadata-only payer-data monitoring. The worker verifies the live revision,
// shares a database lock and sends at most one Technology digest per calendar month.
if (process.env.NODE_ENV !== 'test') {
  let payerDataMonitorRunning = false;
  const timer = setInterval(async () => {
    if (payerDataMonitorRunning) return;
    payerDataMonitorRunning = true;
    try { const { runClaimMdDataMonitor } = await import('./services/claimMdDataMonitor.service.js'); await runClaimMdDataMonitor(); }
    catch { console.warn('[claimmd data monitor] Worker needs configuration or migration review'); }
    finally { payerDataMonitorRunning = false; }
  }, 5 * 60 * 1000);
  timer.unref();
}

// Recovery does not activate existing annual schedule rows or queued follow-ups.
if (process.env.NODE_ENV !== 'test' && process.env.SCHOOL_YEAR_UPDATE_AUTOMATION_ENABLED === 'true') {
  let annualUpdateRunning=false;
  const annualUpdateTick=async()=>{
    if(annualUpdateRunning)return;
    annualUpdateRunning=true;
    try { const {runSchoolYearUpdateAutomation}=await import('./services/schoolYearUpdateAutomation.service.js'); await runSchoolYearUpdateAutomation(); }
    catch(error) { console.warn('[school-annual-update] Worker needs review',error?.code||'annual_update_failed'); }
    finally { annualUpdateRunning=false; }
  };
  setInterval(annualUpdateTick,15*60*1000).unref();
}

// Exchange delivery receipts survive restarts; the monitor resumes unfinished pilot evaluations.
if (process.env.NODE_ENV !== 'test') {
  let exchangeMonitorRunning=false;
  const exchangeTick=async()=>{
    if(exchangeMonitorRunning)return;
    exchangeMonitorRunning=true;
    try {const {monitorClientExchange}=await import('./services/clientExchangeMonitor.service.js');await monitorClientExchange();}
    catch(error){console.warn('[clientExchange] Audit monitor needs retry',error?.code||'monitor_failed');}
    finally{exchangeMonitorRunning=false;}
  };
  setTimeout(exchangeTick,90_000).unref();
  setInterval(exchangeTick,60*1000).unref();
}

// Dedicated telephone joining is dormant until its explicit Voice assets exist.
if (process.env.MEETING_DIAL_IN_VOICE_APPLICATION_ID) {
  let phoneTickRunning = false;
  const phoneTick = async () => {
    if (phoneTickRunning) return;
    const {canRunMeetingPhoneMaintenance}=await import('./services/schedulingWorkerGate.js');
    if (!await canRunMeetingPhoneMaintenance()) return;
    phoneTickRunning = true;
    try { await (await import('./services/meetingDialIn.service.js')).runMeetingDialInTick(); }
    catch (error) { console.warn('[meeting-dial-in] Reconciliation needs retry', error.code || 'storage_unavailable'); }
    finally { phoneTickRunning = false; }
  };
  setInterval(phoneTick, 15000).unref();
}

// Durable devices receive the complete Conversa stream, independently of UI polling.
const mobilePushTimer=setInterval(async()=>{const {mobilePushTick}=await import('./services/mobile/push.service.js');await mobilePushTick();},10000);
mobilePushTimer.unref();

// Temporary clinical audio has a durable cleanup registry; failures retry after a crash.
let clinicalAudioCleanupRunning=false;
const clinicalAudioCleanupTick=async()=>{
 if(clinicalAudioCleanupRunning)return;clinicalAudioCleanupRunning=true;
 try{await (await import('./services/clinicalAudioCleanup.service.js')).retryClinicalAudioCleanup();}
 catch(error){console.warn('[clinical-audio] Cleanup requires retry',error?.code || 'cleanup_unavailable');}
 finally{clinicalAudioCleanupRunning=false;}
};
setTimeout(clinicalAudioCleanupTick,60000).unref();
setInterval(clinicalAudioCleanupTick,60000).unref();

// NoteWorthy's owner-approved trial policy is enforced by durable jobs. Each
// workspace uses a DB advisory lock across replicas; failures remain retryable.
let noteworthyCleanupRunning=false;
const noteworthyCleanupTick=async()=>{
 if(noteworthyCleanupRunning)return;noteworthyCleanupRunning=true;
 try{await (await import('./services/noteworthyDeletion.service.js')).default.tick();}
 catch(error){console.warn('[noteworthy-retention] Cleanup needs retry',error?.code || 'cleanup_unavailable');}
 finally{noteworthyCleanupRunning=false;}
};
setTimeout(noteworthyCleanupTick,45000).unref();
setInterval(noteworthyCleanupTick,5*60*1000).unref();

// Recipient-bound care enrollments resume after automatic or billing verification.
let careInvitationRunning=false;
const careInvitationTick=async()=>{
 if(careInvitationRunning)return;careInvitationRunning=true;
 try{await (await import('./services/careInvitationWorker.service.js')).runCareInvitations();}
 catch(error){console.warn('[care-invitations] Worker needs retry',error?.code||'unavailable');}
 finally{careInvitationRunning=false;}
};
setTimeout(careInvitationTick,45000).unref();
setInterval(careInvitationTick,60000).unref();

let guardianPlanDeliveryRunning=false;
const guardianPlanDeliveryTick=async()=>{
 if(guardianPlanDeliveryRunning)return;guardianPlanDeliveryRunning=true;
 try{await (await import('./services/guardianPlanDelivery.service.js')).retryPendingGuardianPlans();}
 catch(error){console.warn('[guardian-plan-delivery] Worker requires retry',error?.code||'unavailable');}
 finally{guardianPlanDeliveryRunning=false;}
};
setTimeout(guardianPlanDeliveryTick,60000).unref();
setInterval(guardianPlanDeliveryTick,5*60000).unref();
} // Managed background jobs; local API routes/listener remain available.

if (shouldStartServerBackgroundJobs()) {
  const managedWorkerTimers = new Set();
  let workersStarted = false;
  let leaderActive = !shouldUseWorkerLeaderLease();
  let shuttingDown = false;
  let coordinator = null;

  const guardedSetInterval = (fn, delay, ...args) => {
    const wrapped = (...cbArgs) => {
      if (shuttingDown || !leaderActive) return;
      return fn(...cbArgs);
    };
    const handle = globalThis.setInterval(wrapped, delay, ...args);
    managedWorkerTimers.add(handle);
    return handle;
  };

  const guardedSetTimeout = (fn, delay, ...args) => {
    let handle = null;
    const wrapped = (...cbArgs) => {
      if (handle) managedWorkerTimers.delete(handle);
      if (shuttingDown || !leaderActive) return;
      return fn(...cbArgs);
    };
    handle = globalThis.setTimeout(wrapped, delay, ...args);
    managedWorkerTimers.add(handle);
    return handle;
  };

  const ensureWorkersStarted = () => {
    if (workersStarted || shuttingDown) return;
    workersStarted = true;
    registerManagedBackgroundWorkers({
      setInterval: guardedSetInterval,
      setTimeout: guardedSetTimeout
    });
    coordinator?.setRegisteredTimerCount(managedWorkerTimers.size);
  };

  if (shouldUseWorkerLeaderLease()) {
    coordinator = registerGlobalWorkerCoordinator(createWorkerLeaderCoordinator({
      onAcquire: () => {
        leaderActive = true;
        ensureWorkersStarted();
      },
      onLose: () => {
        leaderActive = false;
      }
    }));
    void coordinator.start();
  } else {
    ensureWorkersStarted();
  }

  if (!isBootstrap) {
    process.once('SIGTERM', async () => {
      shuttingDown = true;
      leaderActive = false;
      for (const handle of managedWorkerTimers) {
        globalThis.clearInterval(handle);
        globalThis.clearTimeout(handle);
      }
      managedWorkerTimers.clear();
      await releaseGlobalWorkerLeaderLease().catch(() => {});
      process.exit(0);
    });
  }
}
