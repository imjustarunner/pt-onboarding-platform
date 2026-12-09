import express from 'express';
import { authenticate, requireAgencyAccess } from '../middleware/auth.middleware.js';
import { getSnapshot, getSubmissionReadiness, acceptSavedEnrollment } from '../controllers/unfinishedDigitalForms.controller.js';

const router = express.Router();

router.get('/snapshot', authenticate, requireAgencyAccess, getSnapshot);
router.post('/readiness', authenticate, requireAgencyAccess, getSubmissionReadiness);
router.post('/:submissionId/accept', authenticate, requireAgencyAccess, acceptSavedEnrollment);

export default router;
