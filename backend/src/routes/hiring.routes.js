import { previewIssuedChecklist, updateAssignedTraining } from '../controllers/hireRecordPreview.controller.js';
import { listInterviewPhotos, saveInterviewPhoto, viewInterviewPhoto } from '../controllers/hiringInterviewPhoto.controller.js';
import { hiringFollowupSettings, completeInternalOnboarding, hireOrientation, downloadHirePackageArtifact } from '../controllers/hiring.controller.js';
import { previewHiringPortalReminder, sendHiringPortalReminder } from '../controllers/hiringPortalReminder.controller.js';
import {getWorkbench,getCollection,createCollection,putStandards,postTrainingReview,getTrainingPreview,getCandidateReadiness} from '../controllers/onboardingWorkbench.controller.js';
import {agreementEvidence,agreementEvidenceOptions,viewAgreementEvidence,getActiveAgreementEvidence} from '../controllers/hireAgreementEvidence.controller.js';
import {getOnboardingSteps,postOnboardingStepEvidence,postOnboardingStepComplete,postOnboardingStepOverride,viewOnboardingStepEvidence} from '../controllers/hireOnboardingStepActions.controller.js';
import {hiringWorkspace,hiringTimeline} from '../controllers/hiringWorkspace.controller.js';
import {hiringSetupLibrary,hiringSetupCollection} from '../controllers/hiringSetupLibrary.controller.js';
import {packetPreviewJobFile} from '../controllers/hirePacketPreview.controller.js';
import {markPrehireComplete,getPrehireRequirements,postPrehireRequirementOverride} from '../controllers/hirePrehireCompletion.controller.js';
import { previewHireDocument } from '../controllers/hireDocumentPreview.controller.js';
import {getPeopleOperationsNotificationRecipients,putPeopleOperationsNotificationRecipients} from '../controllers/peopleOperationsNotificationRecipients.controller.js';
import {rehearsalBootstrap,rehearsalI9,rehearsalLink} from '../controllers/itscoRehearsal.controller.js';
import { packetPreviewOptions, packetPreviewReference, packetPreviewContract } from '../controllers/hirePacketPreview.controller.js';
import { getCandidateReferenceWorkspace, postCandidateReferenceContact } from '../controllers/hiring.controller.js';
import { getInterviewBrief, viewInterviewDocument, previewInterviewInvite, resendInterviewInvite } from '../controllers/interviewHub.controller.js';
import {getJobInterviewGuide,saveJobInterviewGuide} from '../controllers/interviewHub.controller.js';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { getPeopleFollowup,generatePeopleFollowup,revisePeopleFollowup,confirmPeopleFollowup,logPeopleFollowupContact } from '../controllers/peopleFollowup.controller.js';
import multer from 'multer';
import { authenticate, requireBackofficeAdmin, requireCapability } from '../middleware/auth.middleware.js';
import {
  listCandidates,
  createCandidate,
  listHiringAssignees,
  listJobDescriptions,
  getAgencyCareersPage,
  updateAgencyCareersPage,
  createJobDescription,
  updateJobDescription,
  deleteJobDescription,
  viewJobDescriptionFile,
  getCandidate,
  getBackgroundCheckAuthorization,
  revealBackgroundCheckAuthorization,
  listCandidateApplications,
  createCandidateNote,
  listCandidateResumes,
  uploadCandidateResume,
  pasteCandidateResume,
  viewCandidateResume,
  deleteCandidateResume,
  reExtractCandidateResume,
  getCandidatePhoto,
  getCandidateResumeSummary,
  generateCandidateResumeSummary,
  transferCandidateAgency,
  archiveCandidate,
  markCandidateNotHired,
  deleteCandidate,
  requestCandidateResearch,
  generateCandidatePreScreenReport,
  promoteCandidateToPendingSetup,
  listCandidateTasks,
  createCandidateTask,
  patchCandidateInterview,
  patchCandidateStage,
  getDashboardStats,
  getPipelineBoard,
  listCandidateReferenceRequests,
  getPrehireReferenceStatus,
  listCandidateReferenceActivity,
  postCandidateReferenceRequestsSend,
  listCandidateReviews,
  createCandidateReview,
  toggleHiringNoteKudos,
  setHiringNoteReaction,
  deleteHiringNoteReaction,
  getMyPendingInterviewSplashes,
  submitMyInterviewSplash,
  getMyPendingTimeCapsuleReveals,
  postTimeCapsuleRevealOpen,
  postTimeCapsuleRevealAcknowledge,
  postTimeCapsuleRevealSnooze,
  listCandidateTimeCapsules,
  createCandidateTimeCapsule,
  openCandidateTimeCapsule,
  getHiringSettings,
  hirePackageDefaults,
  updateHiringSettings,
  updateFingerprintingDefaultInstructions,
  uploadPrehireDocFile,
  addPrehireDocToAgencyDefaults,
  listSignerRoles,
  createSignerRole,
  updateSignerRole,
  deleteSignerRole,
  sendPreHire,
  candidatePrehireDraft,
  previewCandidatePrehire,
  previewCandidateHandbook,
  candidateHirePackages,
  getCandidatePrehireLink,
  emailPrehirePortalLink,
  emailPrehireStaffCopy,
  listPrehireCandidates,
  listOnboardingCandidates,
  sendOnboardingInvite,
  sendDocumentToCandidate
} from '../controllers/hiring.controller.js';
import {
  listTemplates,
  updateTemplate,
  ensureDefaultTemplateHandler,
  listJobQuestionSets,
  getInterviewQuestionOptions,
  createJobQuestionSet,
  updateJobQuestionSet,
  deleteJobQuestionSet,
  listInterviews,
  getInterview,
  createInterview,
  patchInterview,
  getInterviewArtifacts,
  upsertInterviewArtifacts,
  finalizeInterviewHandler,
  endInterviewGuestAccess,
  getInterviewByScheduleEvent,
  getCalendarInterview,
  getInterviewSmsProgram,
  updateCalendarInterview,
  saveCalendarInterviewPreparation,
  listCandidateInterviews,
  randomIcebreaker,
  randomSalutation
} from '../controllers/interviewHub.controller.js';

const router = express.Router();

// Assigned interviewers can use only the scoped room endpoints. Management stays capability-gated.
router.use(authenticate);
// Aggregate reads independently verify the viewer's fresh company permissions.
router.get('/workspace', hiringWorkspace);
router.get('/candidates/:userId/timeline', hiringTimeline);
router.get('/interview-hub/by-schedule-event/:eventId', getInterviewByScheduleEvent);
router.get('/interview-hub/calendar/:eventId', getCalendarInterview);
router.patch('/interview-hub/calendar/:eventId', updateCalendarInterview);
router.put('/interview-hub/calendar/:eventId/preparation', saveCalendarInterviewPreparation);
const interviewPhotoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 0 } }).single('photo');
router.get('/interview-hub/interviews/:id/photos', listInterviewPhotos);
router.post('/interview-hub/interviews/:id/photos', interviewPhotoUpload, saveInterviewPhoto);
router.get('/interview-hub/interviews/:id/photos/:photoId', viewInterviewPhoto);
router.get('/interview-hub/interviews/:id/brief', getInterviewBrief);
router.get('/interview-hub/interviews/:id/documents/:docId', viewInterviewDocument);
router.get('/interview-hub/interviews/:id/artifacts', getInterviewArtifacts);
router.put('/interview-hub/interviews/:id/artifacts', upsertInterviewArtifacts);
router.post('/interview-hub/interviews/:id/finalize', finalizeInterviewHandler);
router.post('/interview-hub/interviews/:id/end-guest-access', endInterviewGuestAccess);
router.get('/orientations', hireOrientation);
router.patch('/orientations/:userId', hireOrientation);
router.post('/orientations/:userId/complete', hireOrientation);
router.use(requireCapability('canManageHiring'));
router.get('/candidates/:userId/follow-up',getPeopleFollowup);
const followupDraftLimit=rateLimit({windowMs:60000,max:10,keyGenerator:req=>`${req.user.id}:${req.query.agencyId || ''}`,
  message:{error:{message:'Please wait a moment before preparing another follow-up draft.'}}});
router.post('/candidates/:userId/follow-up/drafts',followupDraftLimit,generatePeopleFollowup);
router.put('/candidates/:userId/follow-up/drafts/:draftId',revisePeopleFollowup);
router.post('/candidates/:userId/follow-up/drafts/:draftId/confirm',confirmPeopleFollowup);
router.post('/candidates/:userId/follow-up/contacts',logPeopleFollowupContact);
router.get('/followup-settings', hiringFollowupSettings);
router.put('/followup-settings', hiringFollowupSettings);
router.post('/candidates/:userId/internal-onboarding/complete', completeInternalOnboarding);
router.get('/candidates/:userId/hire-artifacts/:kind/:artifactId', downloadHirePackageArtifact);
router.get('/onboarding-workbench',getWorkbench);
router.get('/onboarding-workbench/access/:userId',getCandidateReadiness);
router.get('/onboarding-workbench/training-preview',getTrainingPreview);
router.get('/onboarding-workbench/collections/:packageId',getCollection);
router.post('/onboarding-workbench/collections',createCollection);
router.put('/onboarding-workbench/collections/:packageId',createCollection);
router.put('/onboarding-workbench/standards',putStandards);
router.post('/onboarding-workbench/training-review',postTrainingReview);
router.get('/setup-library',hiringSetupLibrary);
router.get('/setup-library/packages/:packageId',hiringSetupCollection);
router.post('/rehearsal/link', rehearsalLink);
router.get('/packet-preview/job-file', packetPreviewJobFile);
router.get('/rehearsal', rehearsalBootstrap);
router.get('/rehearsal/i9', rehearsalI9);
router.get('/packet-preview/options', packetPreviewOptions);
router.get('/packet-preview/document', previewHireDocument);
router.get('/packet-preview/reference', packetPreviewReference);
router.post('/packet-preview/contract', packetPreviewContract);

const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 }, // 15MB
  fileFilter: (req, file, cb) => {
    const okTypes = new Set([
      'application/pdf',
      'text/plain',
      'image/png',
      'image/jpeg',
      'image/webp',
      'image/gif',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ]);
    if (okTypes.has(file.mimetype)) return cb(null, true);
    return cb(new Error('Unsupported file type'), false);
  }
});

router.get('/dashboard', getDashboardStats);
router.get('/notification-recipients',getPeopleOperationsNotificationRecipients);
router.put('/notification-recipients',putPeopleOperationsNotificationRecipients);
router.get('/pipeline-board', getPipelineBoard);
router.get('/candidates', listCandidates);
router.post('/candidates', createCandidate);
router.patch('/candidates/:userId/stage', patchCandidateStage);
router.get('/me/pending-interview-splashes', getMyPendingInterviewSplashes);
router.post('/me/interview-splash', submitMyInterviewSplash);
router.get('/me/pending-time-capsule-reveals', getMyPendingTimeCapsuleReveals);
router.post('/me/time-capsule-reveals/:entryId/open', postTimeCapsuleRevealOpen);
router.post('/me/time-capsule-reveals/:entryId/acknowledge', postTimeCapsuleRevealAcknowledge);
router.post('/me/time-capsule-reveals/:entryId/snooze', postTimeCapsuleRevealSnooze);
router.get('/assignees', listHiringAssignees);
router.get('/careers-page', getAgencyCareersPage);
router.put('/careers-page', upload.fields([{ name: 'agencyHeroImage', maxCount: 1 }]), updateAgencyCareersPage);
router.get('/job-descriptions', listJobDescriptions);
router.post('/job-descriptions', upload.fields([{ name: 'file', maxCount: 1 }, { name: 'heroImage', maxCount: 1 }, { name: 'jobIcon', maxCount: 1 }]), createJobDescription);
router.put('/job-descriptions/:jobDescriptionId', upload.fields([{ name: 'file', maxCount: 1 }, { name: 'heroImage', maxCount: 1 }, { name: 'jobIcon', maxCount: 1 }]), updateJobDescription);
router.delete('/job-descriptions/:jobDescriptionId', deleteJobDescription);
router.get('/job-descriptions/:jobDescriptionId/view', viewJobDescriptionFile);
router.get('/candidates/:userId', getCandidate);
router.get('/candidates/:userId/background-check-authorization', getBackgroundCheckAuthorization);
router.post('/candidates/:userId/background-check-authorization/reveal', revealBackgroundCheckAuthorization);
router.get('/candidates/:userId/applications', listCandidateApplications);
router.patch('/candidates/:userId/interview', patchCandidateInterview);
router.get('/candidates/:userId/reference-workspace', getCandidateReferenceWorkspace);
router.post('/candidates/:userId/reference-contacts', postCandidateReferenceContact);
router.get('/candidates/:userId/agreement-evidence/active',getActiveAgreementEvidence);
router.get('/candidates/:userId/agreement-evidence/:documentId',viewAgreementEvidence);
router.get('/candidates/:userId/agreement-evidence-options',agreementEvidenceOptions);
router.post('/candidates/:userId/agreement-evidence',upload.single('file'),agreementEvidence);
router.get('/candidates/:userId/prehire-reference-status', getPrehireReferenceStatus);
router.get('/candidates/:userId/reference-requests', listCandidateReferenceRequests);
router.get('/candidates/:userId/reference-activity', listCandidateReferenceActivity);
router.post('/candidates/:userId/reference-requests/send', postCandidateReferenceRequestsSend);
router.get('/candidates/:userId/reviews', listCandidateReviews);
router.post('/candidates/:userId/reviews', createCandidateReview);
router.post('/candidates/:userId/notes', createCandidateNote);
router.post('/candidates/:userId/notes/:noteId/kudos', toggleHiringNoteKudos);
router.post('/candidates/:userId/notes/:noteId/reactions', setHiringNoteReaction);
router.delete('/candidates/:userId/notes/:noteId/reactions', deleteHiringNoteReaction);
router.get('/candidates/:userId/tasks', listCandidateTasks);
router.post('/candidates/:userId/tasks', createCandidateTask);
router.get('/candidates/:userId/time-capsules', listCandidateTimeCapsules);
router.post('/candidates/:userId/time-capsules', createCandidateTimeCapsule);
router.post('/candidates/:userId/time-capsules/:entryId/open', openCandidateTimeCapsule);
router.get('/candidates/:userId/resumes', listCandidateResumes);
router.post('/candidates/:userId/resumes/upload', upload.single('file'), uploadCandidateResume);
router.post('/candidates/:userId/resumes/paste', pasteCandidateResume);
router.get('/candidates/:userId/resumes/:docId/view', viewCandidateResume);
router.post('/candidates/:userId/resumes/:docId/re-extract', reExtractCandidateResume);
router.delete('/candidates/:userId/resumes/:docId', deleteCandidateResume);
router.get('/candidates/:userId/photo', getCandidatePhoto);
router.get('/candidates/:userId/resume-summary', getCandidateResumeSummary);
router.post('/candidates/:userId/resume-summary', generateCandidateResumeSummary);
router.post('/candidates/:userId/transfer-agency', transferCandidateAgency);
router.post('/candidates/:userId/archive', archiveCandidate);
router.post('/candidates/:userId/not-hired', markCandidateNotHired);
router.delete('/candidates/:userId', deleteCandidate);
router.post('/candidates/:userId/research', requestCandidateResearch);
router.post('/candidates/:userId/prescreen', generateCandidatePreScreenReport);
router.post('/candidates/:userId/promote', promoteCandidateToPendingSetup);
router.post('/candidates/:userId/complete-prehire', markPrehireComplete);
router.get('/candidates/:userId/prehire-requirements',getPrehireRequirements);
router.post('/candidates/:userId/prehire-requirements/:stepKey/override',postPrehireRequirementOverride);
router.get('/candidates/:userId/onboarding-steps', getOnboardingSteps);
router.get('/candidates/:userId/onboarding-steps/evidence/:documentId', viewOnboardingStepEvidence);
router.post('/candidates/:userId/onboarding-steps/:stepKey/evidence', upload.single('file'), postOnboardingStepEvidence);
router.post('/candidates/:userId/onboarding-steps/:stepKey/complete', postOnboardingStepComplete);
router.post('/candidates/:userId/onboarding-steps/:stepKey/override', postOnboardingStepOverride);
router.post('/candidates/:userId/onboarding-training', requireBackofficeAdmin, updateAssignedTraining);
router.delete('/candidates/:userId/onboarding-training/:taskId', requireBackofficeAdmin, updateAssignedTraining);
router.get('/candidates/:userId/issued-checklist', previewIssuedChecklist);
router.get('/candidates/:userId/hire-packages', candidateHirePackages);
router.put('/candidates/:userId/hire-packages/:phase', candidateHirePackages);
router.get('/candidates/:userId/prehire-draft', candidatePrehireDraft);
router.put('/candidates/:userId/prehire-draft', candidatePrehireDraft);
router.post('/candidates/:userId/prehire-preview', previewCandidatePrehire);
router.get('/candidates/:userId/prehire-preview/handbook', previewCandidateHandbook);
router.get('/candidates/:userId/prehire-link', getCandidatePrehireLink);
router.post('/candidates/:userId/send-prehire', sendPreHire);
router.post('/candidates/:userId/email-prehire-link', emailPrehirePortalLink);
router.post('/candidates/:userId/portal-reminder/preview', previewHiringPortalReminder);
router.post('/candidates/:userId/portal-reminder', sendHiringPortalReminder);
router.post('/candidates/:userId/email-prehire-staff-copy', emailPrehireStaffCopy);
router.post('/candidates/:userId/send-document', sendDocumentToCandidate);
router.get('/prehire-candidates', listPrehireCandidates);
router.get('/onboarding-candidates', listOnboardingCandidates);
router.post('/candidates/:userId/send-onboarding-invite', sendOnboardingInvite);

// Pre-hire workflow settings
router.get('/package-defaults', hirePackageDefaults);
router.put('/package-defaults/:phase', hirePackageDefaults);
router.get('/settings', getHiringSettings);
router.put('/settings', updateHiringSettings);
router.put('/settings/fingerprinting-instructions', updateFingerprintingDefaultInstructions);
router.post('/prehire-doc-files', upload.single('file'), uploadPrehireDocFile);
router.post('/prehire-docs/agency-default', addPrehireDocToAgencyDefaults);

// Internal signer roles
router.get('/signer-roles', listSignerRoles);
router.post('/signer-roles', createSignerRole);
router.put('/signer-roles/:roleId', updateSignerRole);
router.delete('/signer-roles/:roleId', deleteSignerRole);

// Interview Hub
router.get('/interview-hub/sms-program', getInterviewSmsProgram);
router.get('/interview-hub/templates', listTemplates);
router.post('/interview-hub/templates/ensure-default', ensureDefaultTemplateHandler);
router.put('/interview-hub/templates/:templateId', updateTemplate);
router.get('/interview-hub/job-question-sets', listJobQuestionSets);
router.get('/interview-hub/question-options',getInterviewQuestionOptions);
router.get('/interview-hub/jobs/:jobDescriptionId/guide',getJobInterviewGuide);
router.put('/interview-hub/jobs/:jobDescriptionId/guide',saveJobInterviewGuide);
router.post('/interview-hub/job-question-sets', createJobQuestionSet);
router.put('/interview-hub/job-question-sets/:id', updateJobQuestionSet);
router.delete('/interview-hub/job-question-sets/:id', deleteJobQuestionSet);
router.get('/interview-hub/interviews', listInterviews);
router.get('/interview-hub/interviews/:id', getInterview);
router.post('/interview-hub/invite-preview', previewInterviewInvite);
router.post('/interview-hub/interviews/:id/send-invite', resendInterviewInvite);
router.post('/interview-hub/interviews', createInterview);
router.patch('/interview-hub/interviews/:id', patchInterview);
router.get('/interview-hub/candidates/:userId/interviews', listCandidateInterviews);
router.post('/interview-hub/icebreaker/random', randomIcebreaker);
router.post('/interview-hub/salutation/random', randomSalutation);

export default router;
