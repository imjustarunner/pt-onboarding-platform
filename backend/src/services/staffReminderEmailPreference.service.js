import ClientGuardian from '../models/ClientGuardian.model.js';
import {requireStaffTextConsentAccess} from './staffTextConsentAccess.service.js';
import {authorizedAppointmentNoticeRecipient} from './appointmentFamilyRecipients.service.js';
import {saveSchedulingEmailChoice} from './guardianSchedulingEmailPreferences.service.js';
export async function setStaffReminderEmailPreference({user,clientId,agencyId,recipientId,expectedEmail,enabled,requested},deps={}) {
  const fail=(status,message)=>Object.assign(new Error(message),{status});
  if(typeof enabled!=='boolean' || !Number(recipientId) || !String(expectedEmail || '').trim())throw fail(400,'Choose a linked portal recipient and email preference.');
  if(enabled && requested!==true)throw fail(400,'Confirm that the recipient requested email updates.');
  const client=await (deps.access || requireStaffTextConsentAccess)(user,clientId,agencyId);
  const links=await (deps.links || ClientGuardian.listForClient.bind(ClientGuardian))(client.id);
  const recipient=links.find(row=>Number(row.guardian_user_id)===Number(recipientId) && Number(row.access_enabled)===1);
  if(!recipient || String(recipient.email || '').trim().toLowerCase()!==String(expectedEmail).trim().toLowerCase())throw fail(409,'The recipient or email changed. Refresh before updating this preference.');
  await (deps.authorize || authorizedAppointmentNoticeRecipient)(recipientId,client.id,{agencyId:client.agency_id});
  await (deps.save || saveSchedulingEmailChoice)({agencyId:client.agency_id,guardianUserId:Number(recipientId),email:recipient.email,enabled,actorUserId:user.id});
  return {ok:true,enabled,scope:'agency_linked_dependents'};
}
