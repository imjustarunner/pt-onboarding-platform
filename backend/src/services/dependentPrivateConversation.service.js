import pool from '../config/database.js';
import {ageOn,requireClinicalScope} from './guardianClinicalAccess.service.js';
const fail=(status,message)=>Object.assign(new Error(message),{status});
export const privateConversationEligible=context=>Number.isFinite(ageOn(context?.selected?.date_of_birth)) && ageOn(context.selected.date_of_birth)>=13
  && context.selected.relationship_type==='self' && context.selected.permissions_json?.canMessage!==false;
async function requireContext(userId,input){
 const {personalContext}=await import('./dependentPortal.service.js');
 const context=await personalContext(userId,input);
 if(!privateConversationEligible(context))throw fail(403,'Private provider messaging is available to clients age 13 and older through their own authorized login.');
 if(context.selected.service?.service_kind==='counseling')await requireClinicalScope({userId,clientId:context.clientId,agencyId:context.agencyId,scope:'clinical_messages'});
 return context;
}
export async function privateThreadAccess(userId,threadId,{forSend=false,db=pool}={}){
 const [[row]]=await db.execute('SELECT * FROM dependent_private_conversations WHERE thread_id=?',[threadId]);
 if(!row)return null;
 if(![Number(row.user_id),Number(row.provider_user_id)].includes(Number(userId)))throw fail(403,'This private conversation is only for the client and the recorded provider.');
 const context=await requireContext(row.user_id,{agencyId:row.agency_id,serviceId:row.service_id});
 if(Number(context.clientId)!==Number(row.client_id))throw fail(403,'This private conversation is no longer available.');
 const [members]=await db.execute('SELECT user_id FROM chat_thread_participants WHERE thread_id=?',[threadId]);
 const audience=[...new Set(members.map(member=>Number(member.user_id)))];
 if(audience.length!==2 || !audience.includes(Number(row.user_id)) || !audience.includes(Number(row.provider_user_id)))
  throw fail(403,'This private conversation’s recorded participants need review. No additional family recipients are permitted.');
 const [[provider]]=await db.execute(`SELECT u.id FROM users u JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=? AND ua.is_active=1
 WHERE u.id=? AND u.is_active=1 AND COALESCE(u.is_archived,0)=0 AND u.status IN ('ACTIVE_EMPLOYEE','EHR_ONLY')`,[row.agency_id,row.provider_user_id]);
 if(!provider)throw fail(403,'The recorded provider is no longer available.');
 if(forSend){
  const [[service]]=await db.execute('SELECT provider_user_id,is_active FROM client_service_enrollments WHERE id=? AND client_id=? AND agency_id=? FOR UPDATE',[row.service_id,row.client_id,row.agency_id]);
  if(!service || !Number(service.is_active) || Number(service.provider_user_id)!==Number(row.provider_user_id))throw fail(409,'Open a private conversation with your current assigned provider. This earlier conversation is read-only.');
 }
 return {...row,private:true};
}
export async function openPrivateConversation(userId,input){
 const context=await requireContext(userId,input),providerId=Number(context.selected.service?.provider_user_id);
 if(!providerId || providerId===Number(userId))throw fail(409,'Your care team must assign a provider before private messaging is available.');
 const db=await pool.getConnection();let threadId;
 try{
  await db.beginTransaction();
  await db.execute('SELECT user_id FROM dependent_portal_access WHERE user_id=? FOR UPDATE',[userId]);
  const [[service]]=await db.execute('SELECT provider_user_id,is_active FROM client_service_enrollments WHERE id=? AND client_id=? AND agency_id=? FOR UPDATE',[context.serviceId,context.clientId,context.agencyId]);
  if(!service || !Number(service.is_active) || Number(service.provider_user_id)!==providerId)throw fail(409,'Your provider assignment changed. Refresh before opening a private conversation.');
  const [[existing]]=await db.execute('SELECT thread_id FROM dependent_private_conversations WHERE user_id=? AND agency_id=? AND service_id=? AND provider_user_id=?',[userId,context.agencyId,context.serviceId,providerId]);
  threadId=existing?.thread_id;
  if(!threadId){
   const [thread]=await db.execute("INSERT INTO chat_threads(agency_id,client_id,service_enrollment_id,thread_type,message_channel,name) VALUES(?,?,?,'client_secure','secure','Private client and provider')",[context.agencyId,context.clientId,context.serviceId]);
   threadId=thread.insertId;
   await db.execute('INSERT INTO dependent_private_conversations(thread_id,user_id,client_id,agency_id,service_id,provider_user_id) VALUES(?,?,?,?,?,?)',[threadId,userId,context.clientId,context.agencyId,context.serviceId,providerId]);
   await db.execute('INSERT INTO chat_thread_participants(thread_id,user_id) VALUES(?,?),(?,?)',[threadId,userId,threadId,providerId]);
   const {recordSecureMessageEvent}=await import('./secureMessageBoundary.service.js');
   await recordSecureMessageEvent({agencyId:context.agencyId,threadId,userId,eventType:'private_client_provider_thread_created',executor:db});
  }
  await privateThreadAccess(userId,threadId,{forSend:true,db});
  await db.commit();
 }catch(error){await db.rollback();throw error;}finally{db.release();}
 return {threadId,private:true,shared:false,providerName:context.selected.service.provider_name,participants:[{id:Number(userId),name:'You',role:'client'},{id:providerId,name:context.selected.service.provider_name,role:'provider'}],audience:'Private: only you and your assigned provider can read this conversation. Parents and other family portal accounts cannot access it.'};
}
