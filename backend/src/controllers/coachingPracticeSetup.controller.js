import { coachingPracticeSetup } from '../services/coachingPracticeSetup.service.js';
export async function getCoachingPracticeSetup(req, res, next) {
  try {
    res.set('Cache-Control','no-store').json(await coachingPracticeSetup(Number(req.params.agencyId)));
  } catch (error) { next(error); }
}
