import { guardianNotificationSetup, beginGuardianSmsConsent, stopGuardianTextCategory, setGuardianFailureEmail, renderPortalTextAgreement } from '../services/guardianNotificationSetup.service.js';
const handle = fn => async (req, res, next) => {
  try {
    if (req.guardianPreviewMode) return res.status(403).json({ error: { message: 'Notification setup is unavailable in staff preview.' } });
    const clientId = Number(req.params.clientId), agencyId = req.query?.agencyId || req.body?.agencyId;
    const result = await fn({ userId:req.user.id, clientId, agencyId, locale:req.query.locale, input:req.body });
    if (fn === beginGuardianSmsConsent && (result.activated || result.clients?.some(client => client.activated))) {
      const { logAuditEvent } = await import('../services/auditEvent.service.js');
      await logAuditEvent(req, {actionType:'guardian_text_agreement_accepted', agencyId:Number(agencyId) || null,
        metadata:{clientId,purposes:Object.keys(result.outcomes || {})}});
    } else if (fn === stopGuardianTextCategory && result.saved) {
      const { logAuditEvent } = await import('../services/auditEvent.service.js');
      await logAuditEvent(req, {actionType:'guardian_text_category_turned_off', agencyId:Number(agencyId) || null,
        metadata:{clientId,purpose:result.purpose}});
    }
    if (fn === setGuardianFailureEmail) {
      const { logAuditEvent } = await import('../services/auditEvent.service.js');
      await logAuditEvent(req, {actionType:'guardian_sms_failure_email_preference',agencyId:Number(agencyId) || null,metadata:{enabled:result.enabled}});
    }
    res.json(result);
  } catch (error) { next(error); }
};
export const getSetup = handle(guardianNotificationSetup);
export const beginConsent = handle(beginGuardianSmsConsent);

export const stopCategory = handle(stopGuardianTextCategory);
export const failureEmail = handle(setGuardianFailureEmail);

export async function downloadTextAgreement(req, res, next) {
  try {
    if (req.guardianPreviewMode) return res.status(403).json({error:{message:'Text agreements are unavailable in staff preview.'}});
    const pdf = await renderPortalTextAgreement({
      userId:req.user.id, clientId:Number(req.params.clientId), agencyId:req.query.agencyId, purpose:req.params.purpose
    });
    res.type('pdf').set({'Cache-Control':'private, no-store','Content-Disposition':'attachment; filename="texting-agreement.pdf"'}).send(pdf);
  } catch (error) { next(error); }
}
