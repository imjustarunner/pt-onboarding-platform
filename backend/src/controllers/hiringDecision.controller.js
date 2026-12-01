import { recordNotHired } from '../services/hiringDecision.service.js';

export async function markCandidateNotHired(req, res, next) {
  try {
    const agencyId = Number(req.query.agencyId || req.body?.agencyId || req.user?.agencyId);
    if (req.query.agencyId && req.body?.agencyId && Number(req.query.agencyId) !== Number(req.body.agencyId)) {
      return res.status(400).json({ error: { message: 'Choose one company for this decision.' } });
    }
    res.json(await recordNotHired({ actorUserId: req.user?.id, agencyId,
      candidateUserId: Number(req.params.userId), companyId: req.plotlineCompanyId || req.plotlineHiringAgencyId || null }));
  } catch (error) { next(error); }
}

// Compatibility for saved clients: this URL can no longer archive an account.
export const archiveCandidate = markCandidateNotHired;
