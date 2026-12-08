import { recordIntakeAmendmentOutcome } from '../controllers/intakeSectionAmendment.controller.js';
import express from 'express';
import {
  listReviews,
  openReview,
  writeReview,
  approveReview,
  saveReviewPosition,
} from '../services/diagnosisReview.service.js';

const router = express.Router();
function handle(fn) {
  return async (req, res, next) => {
    try {
      const agencyId = Number(req.query.agencyId);
      if (!Number.isSafeInteger(agencyId) || agencyId < 1)
        return res.status(400).json({ error: { message: 'Select a practice.' } });
      res.set('Cache-Control', 'no-store');
      res.json(await fn(req, agencyId));
    } catch (error) {
      next(error);
    }
  };
}
router.get(
  '/',
  handle((req, id) => listReviews(req.user, id)),
);
router.put(
  '/position',
  handle(async (req, id) => {
    await saveReviewPosition(req.user, id, req.body);
    return { saved: true };
  }),
);
router.get(
  '/list/:key',
  handle((req, id) => openReview(req.user, id, req.params.key)),
);
async function amendmentReceipt(req, agencyId, result) {
  const [, client, , source] = req.params.key.split(':');
  try {
    await recordIntakeAmendmentOutcome(
      req,
      { agencyId, clientId: Number(client), intakeDraftId: Number(source) },
      result,
    );
  } catch {
    result.reviewTaskPending = true;
  }
}
router.post(
  '/list/:key',
  handle(async (req, id) => {
    const result = await writeReview(req.user, id, req.params.key, req.body);
    if (result.amendment) await amendmentReceipt(req, id, result.amendment);
    return result;
  }),
);
router.post(
  '/list/:key/approve',
  handle(async (req, id) => {
    const result = await approveReview(req.user, id, req.params.key, req.body);
    await amendmentReceipt(req, id, result);
    return result;
  }),
);
export default router;
