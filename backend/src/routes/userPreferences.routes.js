import { providerSmsRelaySettings } from '../controllers/providerSmsRelay.controller.js';
import express from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { getUserPreferences, updateUserPreferences, updateKioskPin } from '../controllers/userPreferences.controller.js';
import {
  registerPushSubscription,
  unregisterPushSubscription
} from '../controllers/pushSubscription.controller.js';

import {emailSignatureNote} from '../controllers/emailSignatureNote.controller.js';
import {getScheduleDisplayPreferences,putScheduleDisplayPreferences} from '../controllers/scheduleDisplayPreferences.controller.js';
const router = express.Router();
router.get('/:userId/schedule-display-preferences',authenticate,getScheduleDisplayPreferences);
router.put('/:userId/schedule-display-preferences',authenticate,putScheduleDisplayPreferences);
router.get('/me/email-signature-note',authenticate,emailSignatureNote);
router.put('/me/email-signature-note',authenticate,emailSignatureNote);

// Kiosk PIN (must be before :userId routes)
router.put('/me/kiosk-pin', authenticate, updateKioskPin);

router.get('/:userId/provider-sms-relay', authenticate, providerSmsRelaySettings);
router.put('/:userId/provider-sms-relay', authenticate, providerSmsRelaySettings);

// Get user preferences
router.get('/:userId/preferences', authenticate, getUserPreferences);

// Update user preferences
router.put('/:userId/preferences', authenticate, updateUserPreferences);

// Push subscription (for browser push notifications)
router.post('/:userId/push-subscription', authenticate, registerPushSubscription);
router.delete('/:userId/push-subscription', authenticate, unregisterPushSubscription);

export default router;
