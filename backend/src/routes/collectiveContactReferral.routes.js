import express from 'express';
import rateLimit from 'express-rate-limit';
import { authenticateRequired } from '../middleware/auth.middleware.js';
import { collectiveContactReferrals as referrals } from '../services/collectiveContactReferral.service.js';

const router = express.Router();
router.use(authenticateRequired);
router.use((_req,res,next) => {
  res.set({ 'Cache-Control':'private, no-store', 'Referrer-Policy':'no-referrer' });
  next();
});
const writes = rateLimit({ windowMs: 15 * 60000, max: 40, standardHeaders: true, legacyHeaders: false });
const handle = fn => async (req,res,next) => {
  try { res.json(await fn(req)); }
  catch (error) { next(error); }
};
router.get('/clients/:clientId/options', handle(req => referrals.options(Number(req.params.clientId),req.user)));
router.post('/clients/:clientId/request', writes, handle(req => referrals.submit(Number(req.params.clientId),req.body || {},req.user)));
router.get('/clients/:clientId/incoming', handle(req => referrals.incoming(Number(req.params.clientId),req.user)));
router.post('/clients/:clientId/incoming/:id/packet', writes, handle(req => referrals.issuePacket(Number(req.params.clientId),req.params.id,req.body || {},req.user)));
router.get('/mine', handle(req => referrals.familyList(req.user)));
router.post('/mine/:id/decision', writes, handle(req => referrals.respond(req.params.id,req.body || {},req.user)));
export default router;
