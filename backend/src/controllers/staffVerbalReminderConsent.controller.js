import {staffReminderConsentContext,recordStaffCombinedTextConsent,recordStaffVerbalReminderConsent} from '../services/staffVerbalReminderConsent.service.js';
import Sms from '../services/vonage.service.js';
import { refreshClientSessionNotifications } from '../services/sessionPreferenceSchedule.service.js';
import {logClientAccess} from '../services/clientAccessLog.service.js';
export async function getStaffReminderConsent(req,res,next){
 try{const result=await staffReminderConsentContext(req.user,req.params.id,{guardianId:req.query?.guardianId});await logClientAccess(req,Number(req.params.id),'view_reminder_text_consent');res.set('Cache-Control','no-store').json(result);}catch(error){next(error);}
}
export async function saveStaffReminderConsent(req,res,next){
  try {
    const input = req.body || {};
    const record = input.purpose === 'both' ? recordStaffCombinedTextConsent : recordStaffVerbalReminderConsent;
    const result = await record({
      user: req.user, clientId: req.params.id, input,
      sendConfirmation: message => Sms.sendSms(message), refreshReminders: refreshClientSessionNotifications
    });
    res.set('Cache-Control', 'no-store').json(result);
  } catch (error) { next(error); }
}
