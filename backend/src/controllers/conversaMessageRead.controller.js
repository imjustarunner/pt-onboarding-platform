import { recordPersonalMessageReads } from '../services/conversaMessageRead.service.js';

export async function postSecureMessageRead(req, res, next) {
  try {
    if (req.guardianPreviewMode) throw Object.assign(new Error('Preview cannot acknowledge messages.'), { status: 403 });
    const demoAgency = req.user?.demoMode === true ? req.user.agencyId : null;
    if (req.user?.demoMode === true && (!Number.isSafeInteger(Number(demoAgency)) || Number(demoAgency) < 1)) throw Object.assign(new Error('Invalid preview context.'), { status: 403 });
    const receipt = await recordPersonalMessageReads({
      userId: req.user.id, threadId: req.params.threadId, messageIds: req.body?.messageIds,
      observedReadEpoch: req.body?.observedReadEpoch, secureOnly: true,
      strictAgencyId: req.auricwellPreview?.agencyId ?? demoAgency
    });
    res.set('Cache-Control', 'private, no-store').json(receipt);
  } catch (error) { next(error); }
}
