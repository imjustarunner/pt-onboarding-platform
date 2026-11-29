import pool from '../config/database.js';
import Notification from '../models/Notification.model.js';
// Portal records are independent of email/SMS choices and first sign-in.
// Eligibility comes from the existing current appointment relationships.
export async function publishAppointmentPortalNotice({batchId,appointmentId,agencyId,clientId,recipients,message},deps={}){
 const db=deps.db || pool,create=deps.create || (data=>Notification.create(data));
 let created=0;
 for(const recipient of recipients){
  if(!Number.isSafeInteger(Number(recipient.userId)) || Number(recipient.userId)<1)continue;
  const [[existing]]=await db.execute(`SELECT id FROM notifications WHERE user_id=? AND agency_id=? AND related_entity_type='appointment'
    AND related_entity_id=? AND JSON_UNQUOTE(JSON_EXTRACT(audience_json,'$.scheduleNoticeBatchId'))=? LIMIT 1`,[recipient.userId,agencyId,appointmentId,String(batchId)]);
  if(existing)continue;
  await create({userId:recipient.userId,agencyId,type:'program_reminder',severity:'info',title:message.subject,message:message.text,
    relatedEntityType:'appointment',relatedEntityId:appointmentId,audienceJson:{clientId,scheduleNoticeBatchId:batchId},actorSource:'system'});
  created++;
 }
 return {created};
}
