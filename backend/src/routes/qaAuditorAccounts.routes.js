import express from 'express';
import { authenticate, requireSuperAdmin } from '../middleware/auth.middleware.js';
import {
  listAccounts,
  checkAgency450Hygiene,
  createAccount,
  patchAccount,
  revokeAccount,
  reactivateAccount
} from '../controllers/qaAuditorAdmin.controller.js';

const router = express.Router();

router.use(authenticate, requireSuperAdmin, (_req, res, next) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.set('Pragma', 'no-cache');
  res.set('Referrer-Policy', 'no-referrer');
  next();
});

router.get('/', listAccounts);
router.get('/agency-450-hygiene', checkAgency450Hygiene);
router.post('/', createAccount);
router.patch('/:id', patchAccount);
router.post('/:id/revoke', revokeAccount);
router.post('/:id/reactivate', reactivateAccount);

export default router;
