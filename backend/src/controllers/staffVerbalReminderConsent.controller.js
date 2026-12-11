import {staffReminderConsentContext,recordStaffCombinedTextConsent,recordStaffVerbalReminderConsent,recoverStaffIntakeTextConsent} from '../services/staffVerbalReminderConsent.service.js';
import Sms from '../services/vonage.service.js';
import { refreshClientSessionNotifications } from '../services/sessionPreferenceSchedule.service.js';
import {logClientAccess} from '../services/clientAccessLog.service.js';
import {setStaffReminderEmailPreference} from '../services/staffReminderEmailPreference.service.js';
export async function saveStaffReminderEmailPreference(req,res,next){
 try{
  if(req.guardianPreviewMode || req.user?.demoMode || req.user?.switchedFromUserId)return res.status(403).json({error:{message:'Use your own staff account to update recipient choices.'}});
  const result=await setStaffReminderEmailPreference({...req.body,user:req.user,clientId:Number(req.params.id)});
  await logClientAccess(req,Number(req.params.id),'update_recipient_reminder_email_preference');res.set('Cache-Control','no-store').json(result);
 }catch(error){next(error);}
}
export async function getStaffReminderConsent(req,res,next){
 try{if(req.guardianPreviewMode || req.user?.demoMode || req.user?.switchedFromUserId)return res.status(403).json({error:{message:'Use your own staff account to review consent.'}});const result=await staffReminderConsentContext(req.user,req.params.id,{guardianId:req.query?.guardianId, agencyId:req.query?.agencyId});await logClientAccess(req,Number(req.params.id),'view_reminder_text_consent');res.set('Cache-Control','no-store').json(result);}catch(error){next(error);}
}
export async function saveStaffReminderConsent(req,res,next){
  try {
    if (req.guardianPreviewMode || req.user?.demoMode || req.user?.switchedFromUserId) return res.status(403).json({error:{message:'Use your own staff account to record consent.'}});
    const input = req.body || {};
    const record = input.activateSavedIntake === true ? recoverStaffIntakeTextConsent
      : input.purpose === 'both' ? recordStaffCombinedTextConsent : recordStaffVerbalReminderConsent;
    const result = await record({
      user: req.user, clientId: req.params.id, agencyId: input.agencyId, input,
      sendConfirmation: message => Sms.sendSms(message), refreshReminders: refreshClientSessionNotifications
    });
    res.set('Cache-Control', 'no-store').json(result);
  } catch (error) { next(error); }
}

export async function sendStaffProviderTextConsentRequest(req,res,next) {
  try {
    if (req.guardianPreviewMode || req.user?.demoMode || req.user?.switchedFromUserId) {
      return res.status(403).json({error:{message:'Use your own staff account to request provider-texting consent.'}});
    }
    const { requestProviderTextConsent } = await import('../services/providerTextConsentRequest.service.js');
    const clientId = Number(req.params.id);
    const { agencyId, recipientId, expectedEmail } = req.body || {};
    const result = await requestProviderTextConsent({actor:req.user,clientId,agencyId,recipientId:Number(recipientId),expectedEmail});
    await logClientAccess(req,clientId,'request_provider_text_consent');
    return res.set('Cache-Control','no-store').json(result);
  } catch (error) { next(error); }
}
