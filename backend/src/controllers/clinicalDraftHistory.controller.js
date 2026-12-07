import { clinicalDraftHistoryReader } from '../services/clinicalDraftHistory.service.js';

export async function listClinicalDraftHistory(req, res, next) {
  res.set('Cache-Control', 'no-store');
  try { res.json(await clinicalDraftHistoryReader.list({ draftId: req.params.draftId, user: req.user, cursor: req.query.cursor, limit: req.query.limit })); }
  catch (error) { next(error); }
}
export async function getClinicalDraftHistory(req, res, next) {
  res.set('Cache-Control', 'no-store');
  try { res.json(await clinicalDraftHistoryReader.detail({ draftId: req.params.draftId, historyId: req.params.historyId, user: req.user })); }
  catch (error) { next(error); }
}
