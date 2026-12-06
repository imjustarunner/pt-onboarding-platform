import { resolveRegisteredSmsSender, getSmsSender } from '../services/smsCompliance.service.js';
import { assertCompanyEventSmsCampaign } from '../utils/companyEventSms.js';
import { hasActiveMeetingMembership } from '../services/meetingJoinPolicy.service.js';
import { meetingNotificationCenter, readMeetingCommunications, savedMeetingEmail, saveMeetingNotificationSettings } from '../services/meetingCommunications.service.js';
const handle=fn=>async(req,res,next)=>{try{
 res.set('Cache-Control','private, no-store');
 if(req.teamMeetingInvitationAccess)return res.status(403).json({error:{message:'Sign in to review meeting communications.'}});
 res.json(await fn(req));
}catch(error){next(error);}};
function filters(input={}) {
 const value={search:String(input.search || '').trim().slice(0,160),channel:String(input.channel || ''),status:String(input.status || ''),offset:Math.max(0,Math.min(Number.parseInt(input.offset,10)||0,100000))};
 if(value.channel && !['email','sms','in_app'].includes(value.channel))throw Object.assign(new Error('Choose a valid notification channel.'),{status:400});
 for(const key of ['from','to'])if(input[key]){if(!/^\d{4}-\d{2}-\d{2}$/.test(input[key]))throw Object.assign(new Error('Choose a valid date range.'),{status:400});value[key]=input[key];}
 return value;
}
export const getMeetingNotificationCenter=handle(req=>meetingNotificationCenter(req.params.type,Number(req.params.meetingId),req.user,filters(req.query)));
export const putMeetingNotificationCenter=handle(req=>saveMeetingNotificationSettings(req.params.type,Number(req.params.meetingId),req.user,req.body));
export const getMeetingEmailRecord=handle(req=>savedMeetingEmail(req.params.type,Number(req.params.meetingId),Number(req.params.communicationId),req.user));
export const searchMeetingCommunications=handle(async req=>{
 const agencyId=Number(req.query.agencyId);
 if(!Number.isSafeInteger(agencyId) || !await hasActiveMeetingMembership(agencyId,req.user.id))throw Object.assign(new Error('Active organization access is required.'),{status:403});
 return readMeetingCommunications({agencyId,actor:req.user,...filters(req.query)});
});

export const meetingNotificationChannelOptions=handle(async req=>{
 const agencyId=Number(req.query.agencyId);if(!Number.isSafeInteger(agencyId) || !await hasActiveMeetingMembership(agencyId,req.user.id))throw Object.assign(new Error('Active organization access is required.'),{status:403});
 let text=false;try{const from=await resolveRegisteredSmsSender({agencyId,purpose:'workforce',requiredPurpose:'polling'});if(from){assertCompanyEventSmsCampaign(await getSmsSender(from),'staff','workforce');text=true;}}catch{}
 return {availableChannels:['email','in_app',...(text?['sms']:[])]};
});
