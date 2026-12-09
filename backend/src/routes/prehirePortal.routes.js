import { recordPortalInteraction } from '../controllers/hireRecordPreview.controller.js';
import { saveWorkflowStep, uploadWorkflowFile, viewWorkflowFile, previewPortalDocument } from '../controllers/hirePortalWorkflow.controller.js';
import express from 'express';
import { portalFingerprintingScreenshot } from '../controllers/hireFingerprintingScreenshot.controller.js';
import {portalStaffEnrollments} from '../controllers/hireStaffEnrollments.controller.js';
import {portalHiringChoices} from '../controllers/hiringCommunication.controller.js';
import { listSupervisionAgreements, signAgreement, downloadAgreement } from '../controllers/supervisionAgreement.controller.js';
import { portalTrainingAction } from '../controllers/portalTraining.controller.js';
import multer from 'multer';
import { body } from 'express-validator';
import { enforcePortalWritePhase } from '../middleware/portalWritePhase.middleware.js';
import {plotlineCandidateTrial} from '../middleware/plotlinePublicTrial.middleware.js';
import { portal as portalDocumentAnalytics } from '../controllers/documentAnalytics.controller.js';
import { portalLearning } from '../controllers/companyDocumentLearning.controller.js';
import { authenticatePrehireToken } from '../middleware/prehirePortalAuth.middleware.js';
import { handbookAssistantLimit } from '../middleware/handbookAssistantLimit.middleware.js';
import { answerPortalHandbook } from '../controllers/prehirePortal.controller.js';
import {
  getPortal,
  portalActivity,
  viewPortalSignedFile,
  getPortalTask,
  portalConsent,
  portalIntent,
  portalSign,
  portalAcknowledge,
  portalComplete,
  listPortalMessages,
  sendPortalMessage,
  completeIntakeFormTask,
  getPortalModule,
  getPortalModuleContent,
  getPortalModuleFormDefinition,
  submitPortalModuleForm,
  uploadPortalModuleFormFile,
  completePortalModule,
  startPortalModule,
  getPortalCredentialPacket,
  confirmPortalCredentialIdentity,
  acknowledgePortalCredentialSystem,
  acknowledgePortalCredentialAccounts,
  revealPortalCredentialTempPassword,
  getPortalAccountSuggestions,
  checkPortalAccountEmail,
  provisionPortalAccount,
  setPortalAccountPassword,
  getPortalSubmissions,
  getPortalHandbook,
  getPortalContractHandbookReference,
  submitPortalBackgroundCheck,
  recordPortalHandbookOpen,
  completePortalChecklistItem,
  acknowledgePortalJobDescription,
  uploadPortalPrehireDocument,
  viewPortalPrehireDocFile,
  viewPortalSubmissionFile,
  signPortalCompanyDocument,
  acknowledgePortalDocumentReceipt
} from '../controllers/prehirePortal.controller.js';

const router = express.Router();

const prehireDocUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /pdf|image|jpeg|jpg|png|webp|heic|msword|officedocument/i.test(
      `${file.mimetype || ''} ${file.originalname || ''}`
    );
    cb(ok ? null : new Error('Unsupported file type'), ok);
  }
});

// All routes validated by the pre-hire token — token is the :token route param
router.use('/:token', authenticatePrehireToken, plotlineCandidateTrial, enforcePortalWritePhase);
router.get('/:token/supervision-agreements', listSupervisionAgreements);
router.post('/:token/supervision-agreements/:agreementId/sign', signAgreement);
router.get('/:token/supervision-agreements/:agreementId/pdf', downloadAgreement);

const workflowUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
router.post('/:token/workflow/:stepKey', saveWorkflowStep);
router.post('/:token/workflow/:stepKey/upload', workflowUpload.single('file'), uploadWorkflowFile);
router.get('/:token/workflow/:phase/:stepKey/file', viewWorkflowFile);
router.get('/:token/workflow/denver-school-fingerprinting/images/:screenshotId', portalFingerprintingScreenshot);
router.get('/:token/tasks/:taskId/preview', previewPortalDocument);

router.get('/:token/staff-enrollments',portalStaffEnrollments);
router.post('/:token/staff-enrollments',portalStaffEnrollments);
router.get('/:token/hiring-notifications',portalHiringChoices);
router.put('/:token/hiring-notifications',portalHiringChoices);
router.get('/:token', getPortal);
router.post('/:token/interaction', recordPortalInteraction);
router.get('/:token/messages', listPortalMessages);
router.post(
  '/:token/messages',
  [body('message').trim().notEmpty().withMessage('message is required')],
  sendPortalMessage
);
router.post('/:token/complete', portalComplete);
router.post('/:token/activity', portalActivity);
router.get('/:token/tasks/:taskId', getPortalTask);
router.get('/:token/tasks/:taskId/signed-file', viewPortalSignedFile);
router.post('/:token/tasks/:taskId/consent', portalConsent);
router.post('/:token/tasks/:taskId/intent', portalIntent);
router.post(
  '/:token/tasks/:taskId/sign',
  [body('signatureData').notEmpty().withMessage('Signature data is required')],
  portalSign
);
router.post('/:token/tasks/:taskId/acknowledge', portalAcknowledge);
router.post('/:token/tasks/:taskId/complete-form', completeIntakeFormTask);

router.get('/:token/credential-packet', getPortalCredentialPacket);
router.post('/:token/credential-packet/confirm-identity', confirmPortalCredentialIdentity);
router.post('/:token/credential-packet/acknowledge', acknowledgePortalCredentialAccounts);
router.post('/:token/credential-packet/systems/:systemKey/acknowledge', acknowledgePortalCredentialSystem);
router.post('/:token/credential-packet/systems/:systemKey/reveal-temp-password', revealPortalCredentialTempPassword);

router.get('/:token/account/suggestions', getPortalAccountSuggestions);
router.post('/:token/account/check-email', checkPortalAccountEmail);
router.post(
  '/:token/account/provision',
  [body('workEmail').optional().isString(), body('email').optional().isString()],
  provisionPortalAccount
);
router.post(
  '/:token/account/set-password',
  [
    body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
    body('confirmPassword').optional().isString()
  ],
  setPortalAccountPassword
);
router.get('/:token/submissions', getPortalSubmissions);
router.post('/:token/document-analytics/sessions', portalDocumentAnalytics('start'));
router.post('/:token/document-analytics/events', portalDocumentAnalytics('event'));
router.get('/:token/document-learning', portalLearning('catalog'));
router.get('/:token/document-learning/courses/:key/read', portalLearning('read'));
router.post('/:token/document-learning/courses/:key/start', portalLearning('start'));
router.get('/:token/document-learning/enrollments/:id', portalLearning('detail'));
router.put('/:token/document-learning/enrollments/:id/checkpoint', portalLearning('checkpoint'));
router.post('/:token/document-learning/enrollments/:id/reading', portalLearning('reading'));
router.post('/:token/document-learning/enrollments/:id/reflection', portalLearning('reflection'));
router.post('/:token/document-learning/enrollments/:id/quiz', portalLearning('quiz'));
router.post('/:token/document-learning/enrollments/:id/heartbeat', portalLearning('heartbeat'));
router.post('/:token/document-learning/enrollments/:id/time', portalLearning('time'));
router.post('/:token/document-learning/enrollments/:id/answer', handbookAssistantLimit, portalLearning('answer'));
router.get('/:token/resources/handbook/reference', getPortalContractHandbookReference);
router.get('/:token/resources/handbook', getPortalHandbook);
router.post('/:token/resources/handbook/answer', handbookAssistantLimit, answerPortalHandbook);
router.post('/:token/background-check', submitPortalBackgroundCheck);
router.post('/:token/resources/handbook/open', recordPortalHandbookOpen);
router.post('/:token/checklist/:itemKey/complete', completePortalChecklistItem);
router.post(
  '/:token/job-description/acknowledge',
  [body('signatureData').notEmpty().withMessage('Signature is required')],
  acknowledgePortalJobDescription
);
router.get('/:token/documents/:docId/file', viewPortalPrehireDocFile);
router.get('/:token/submissions/files/:docId', viewPortalSubmissionFile);
router.post(
  '/:token/documents/:docId/sign',
  [body('signatureData').notEmpty().withMessage('Signature is required')],
  signPortalCompanyDocument
);
router.post(
  '/:token/documents/upload',
  (req, res, next) => {
    prehireDocUpload.single('file')(req, res, (err) => {
      if (err) return res.status(400).json({ error: { message: err.message || 'Upload failed' } });
      return next();
    });
  },
  uploadPortalPrehireDocument
);

// Token-scoped module / employee-info form (no login required)
router.get('/:token/modules/:moduleId', getPortalModule);
router.get('/:token/modules/:moduleId/content', getPortalModuleContent);
router.get('/:token/modules/:moduleId/form-definition', getPortalModuleFormDefinition);
router.post('/:token/modules/:moduleId/form-submit', submitPortalModuleForm);
router.post('/:token/modules/:moduleId/form-upload', uploadPortalModuleFormFile);
router.post('/:token/modules/:moduleId/complete', completePortalModule);
router.post('/:token/modules/:moduleId/progress/start', startPortalModule);

router.get('/:token/modules/:moduleId/acknowledgment', portalTrainingAction('checkAcknowledgment'));
router.get('/:token/modules/:moduleId/acknowledgment/details', portalTrainingAction('getAcknowledgment'));
router.post('/:token/modules/:moduleId/acknowledgment', portalTrainingAction('acknowledgeModule'));
router.post('/:token/modules/:moduleId/quiz', [body('answers').isArray()], portalTrainingAction('submitQuiz'));
router.get('/:token/modules/:moduleId/responses', portalTrainingAction('getResponses'));
router.post('/:token/modules/:moduleId/responses', portalTrainingAction('saveResponse'));
router.post('/:token/modules/:moduleId/knowledge-check', portalTrainingAction('knowledgeCheck'));
router.post('/:token/documents/:docId/receipt', acknowledgePortalDocumentReceipt);

export default router;
