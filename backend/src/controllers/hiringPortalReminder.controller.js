import { hiringPortalReminders } from '../services/hiringPortalReminder.service.js';
const input = req => ({ actorUserId:req.user.id, agencyId:Number(req.query.agencyId), userId:Number(req.params.userId),
  companyId:req.plotlineCompanyId || req.plotlineHiringAgencyId || null, note:req.body?.note,
  requestKey:req.body?.requestKey, previewHash:req.body?.previewHash });
export async function previewHiringPortalReminder(req,res,next) {
  try { res.set('Cache-Control','no-store').json(await hiringPortalReminders().preview(input(req))); } catch (error) { next(error); }
}
export async function sendHiringPortalReminder(req,res,next) {
  try {
    const result = await hiringPortalReminders().send(input(req));
    res.status(result.status==='pending' || result.status==='sending' ? 202 : 200).set('Cache-Control','no-store').json(result);
  } catch (error) { next(error); }
}
